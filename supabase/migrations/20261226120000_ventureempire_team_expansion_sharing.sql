-- Only the verified service RPC may resolve team access. Never copy purchases.
create or replace function ve_private.team_packs(p_room uuid)
returns text[] language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(distinct o.pack_id order by o.pack_id),array[]::text[])
  from ve_private.team_members t join ve_private.expansion_ownerships o on t.member_id=o.member_id
  where t.room_id=p_room and t.approved and o.source='verified_purchase'
$$;
revoke all on function ve_private.team_packs(uuid) from public,anon,authenticated;

-- Match Simulation.locationState so a team can leave a suspended branch.
create or replace function ve_private.team_site_state(company jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
    select (select jsonb_object_agg(key,value) from jsonb_each(company)
        where key in ('money','restrictedCash','products','warehouses','employees','campaigns',
          'competitors','difficulty','reputation','event','loan','repaid','finances','history',
          'lastWeek','locationName')) ||
        jsonb_build_object('strategy',(select jsonb_object_agg(key,value)
          from jsonb_each(company->'strategy') where key in ('supplier','orders','contracts',
          'interviews','department','acquisitions','acquisitionValues')))
$$;
revoke all on function ve_private.team_site_state(jsonb) from public,anon,authenticated;

create or replace function ve_private.team_pack_change_allowed(previous jsonb, proposed jsonb, packs text[])
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
declare
    -- Generated from expansion-catalog.js and checked in the Node suite.
    cities constant jsonb := '{"Paris":"europe:paris","Berlin":"europe:berlin","Madrid":"europe:madrid","Rome":"europe:rome","Amsterdam":"europe:amsterdam","Brussels":"europe:brussels","Zurich":"europe:zurich","Vienna":"europe:vienna","Lisbon":"europe:lisbon","Stockholm":"europe:stockholm","Tokyo":"asia:tokyo","Osaka":"asia:osaka","Beijing":"asia:beijing","Shanghai":"asia:shanghai","Shenzhen":"asia:shenzhen","Guangzhou":"asia:guangzhou","Seoul":"asia:seoul","Busan":"asia:busan","Mumbai":"asia:mumbai","Delhi":"asia:delhi","Bengaluru":"asia:bengaluru","Singapore":"asia:singapore","Kuala Lumpur":"asia:kuala-lumpur","Bangkok":"asia:bangkok","Hanoi":"asia:hanoi","Ho Chi Minh City":"asia:ho-chi-minh-city","Jakarta":"asia:jakarta","Manila":"asia:manila","Taipei":"asia:taipei","Hong Kong":"asia:hong-kong","New York":"north-america:new-york","Los Angeles":"north-america:los-angeles","Chicago":"north-america:chicago","Houston":"north-america:houston","Miami":"north-america:miami","Seattle":"north-america:seattle","Boston":"north-america:boston","San Francisco":"north-america:san-francisco","Dallas":"north-america:dallas","Washington DC":"north-america:washington-dc","Toronto":"north-america:toronto","Vancouver":"north-america:vancouver","Montreal":"north-america:montreal","Ottawa":"north-america:ottawa","Calgary":"north-america:calgary","Mexico City":"north-america:mexico-city","Guadalajara":"north-america:guadalajara","Monterrey":"north-america:monterrey","São Paulo":"south-america:sao-paulo","Rio de Janeiro":"south-america:rio-de-janeiro","Brasília":"south-america:brasilia","Buenos Aires":"south-america:buenos-aires","Córdoba":"south-america:cordoba","Santiago":"south-america:santiago","Bogotá":"south-america:bogota","Medellín":"south-america:medellin","Lima":"south-america:lima","Montevideo":"south-america:montevideo","Quito":"south-america:quito","Asunción":"south-america:asuncion","Johannesburg":"africa:johannesburg","Cape Town":"africa:cape-town","Durban":"africa:durban","Cairo":"africa:cairo","Alexandria":"africa:alexandria","Lagos":"africa:lagos","Abuja":"africa:abuja","Nairobi":"africa:nairobi","Mombasa":"africa:mombasa","Casablanca":"africa:casablanca","Rabat":"africa:rabat","Accra":"africa:accra","Addis Ababa":"africa:addis-ababa","Dar es Salaam":"africa:dar-es-salaam","Kigali":"africa:kigali","Dakar":"africa:dakar","Sydney":"oceania:sydney","Melbourne":"oceania:melbourne","Brisbane":"oceania:brisbane","Perth":"oceania:perth","Adelaide":"oceania:adelaide","Canberra":"oceania:canberra","Gold Coast":"oceania:gold-coast","Auckland":"oceania:auckland","Wellington":"oceania:wellington","Christchurch":"oceania:christchurch","Hamilton":"oceania:hamilton","Suva":"oceania:suva","Port Moresby":"oceania:port-moresby","McMurdo":"antarctica:mcmurdo","Amundsen-Scott South Pole":"antarctica:amundsen-scott","Rothera":"antarctica:rothera","Halley":"antarctica:halley","Palmer":"antarctica:palmer","Davis":"antarctica:davis","Casey":"antarctica:casey","Mawson":"antarctica:mawson","Concordia":"antarctica:concordia","Neumayer III":"antarctica:neumayer","Princess Elisabeth Antarctica":"antarctica:princess-elizabeth","Scott Base":"antarctica:scott-base"}'::jsonb;
    prev jsonb := coalesce(previous->'strategy','{}'::jsonb);
    next_state jsonb := coalesce(proposed->'strategy','{}'::jsonb);
    old_sites jsonb := coalesce(previous->'otherLocations','{}'::jsonb);
    new_sites jsonb := coalesce(proposed->'otherLocations','{}'::jsonb);
    old_active text := cities->>(previous->>'activeLocation');
    new_active text := cities->>(proposed->>'activeLocation');
    k text;
    rule record;
begin
    if proposed is null or packs is null or jsonb_typeof(next_state)<>'object'
       or jsonb_typeof(new_sites)<>'object'
       or proposed ?| array['teamPacks','teamRoom','owned','developerPacks','testGrants'] then
        return false;
    end if;
    -- Old companies may acquire empty defaults on migration.
    for rule in select * from (values
        ('europe','europeCities','[]'::jsonb),
        ('asia','asiaCities','[]'::jsonb),
        ('north-america','northAmericaCities','[]'::jsonb),
        ('south-america','southAmericaCities','[]'::jsonb),
        ('africa','africaCities','[]'::jsonb),
        ('oceania','oceaniaCities','[]'::jsonb),
        ('antarctica','antarcticaCities','[]'::jsonb),
        ('antarctica','antarctica','{"season":"Summer","contracts":[],"infrastructure":[],"compliance":50,"reputation":0,"deliveries":[]}'::jsonb),
        ('careers','career','{"level":0,"experience":0,"savings":0,"salary":0,"employer":"","role":"","skills":[],"qualifications":[],"achievements":[]}'::jsonb),
        ('careers','careerMode','null'::jsonb),
        ('industrial-revolution','industrial','{"factories":[],"materials":{},"research":[]}'::jsonb),
        ('financial-district','financial','{"cashReserves":0,"bonds":[],"deposits":[],"forecast":""}'::jsonb),
        ('corporate-empire','corporate','{"grantClaimed":false,"subsidiaries":[],"executives":{},"departments":{}}'::jsonb)
    ) as fields(pack,field,empty_value) loop
        if not (rule.pack=any(packs)) and
           coalesce(prev->rule.field,rule.empty_value) is distinct from coalesce(next_state->rule.field,rule.empty_value) then
            return false;
        end if;
    end loop;
    if prev#>>'{corporate,grantClaimed}'='true'
       and next_state#>>'{corporate,grantClaimed}' is distinct from 'true' then return false; end if;
    if new_active is not null and not (split_part(new_active,':',1)=any(packs)) then return false; end if;
    if old_active is not null and not (split_part(old_active,':',1)=any(packs)) then
        old_sites := old_sites || jsonb_build_object(old_active,ve_private.team_site_state(previous));
    end if;
    for k in select jsonb_object_keys(old_sites || new_sites) loop
        if (position(':' in k)>0 or cities ? k)
           and not (split_part(coalesce(cities->>k,k),':',1)=any(packs))
           and old_sites->k is distinct from new_sites->k then return false; end if;
    end loop;
    return true;
end;
$$;
revoke all on function ve_private.team_pack_change_allowed(jsonb,jsonb,text[]) from public,anon,authenticated;

-- Preserve the existing service-only identity, room locks, revisions, invite and vote rules.
CREATE OR REPLACE FUNCTION public.ve_team_member(p_member uuid, p_name text, p_action text, p_room uuid DEFAULT NULL::uuid, p_code text DEFAULT NULL::text, p_expected bigint DEFAULT NULL::bigint, p_company jsonb DEFAULT NULL::jsonb, p_candidate uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r ve_private.rooms%rowtype; k bytea; m ve_private.team_members%rowtype; roster jsonb; pending jsonb; n text; current_poll uuid; joined_member uuid; requires_unanimous constant boolean := false; vote jsonb; packs text[]; access_changed boolean := false;
begin
 if p_member is null or p_name is null or p_action is null then raise exception 'Invalid identity'; end if;
 n := left(trim(p_name),40);
 if n='' then n:='Player '||left(p_member::text,8); end if;
 if p_action='list' then
  return jsonb_build_object('teams', coalesce((select jsonb_agg(jsonb_build_object('id',q.room_id,'name',q.company->>'name','approved',t.approved,'deleteVote',case when t.approved and d.id is not null then jsonb_build_object('id',d.id,'voted',exists(select 1 from ve_private.company_delete_ballots b where b.poll_id=d.id and b.member_id=p_member),'unanimous',requires_unanimous) end) order by q.touched desc) from ve_private.team_members t join ve_private.rooms q on q.room_id=t.room_id left join ve_private.company_delete_polls d on d.room_id=q.room_id where q.deleted_at is null and t.member_id=p_member and q.touched>=now()-interval '90 days'),'[]'::jsonb));
 end if;
 if p_action in ('create','join') then
  if p_code is null or p_code !~ '^[0-9a-f]{32}$' then return jsonb_build_object('error','Invalid team code'); end if;
  k:=sha256(convert_to(p_code,'UTF8'));
  if p_action='create' then
   if (jsonb_typeof(p_company)='object' and jsonb_typeof(p_company->'name')='string' and jsonb_typeof(p_company->'week')='number' and jsonb_typeof(p_company->'products')='array' and octet_length(p_company::text)<=1500000) is not true then return jsonb_build_object('error','Invalid company'); end if;
   if not ve_private.team_pack_change_allowed('{}'::jsonb,p_company,array[]::text[]) then
    return jsonb_build_object('error','Start a new team with a fresh company');
   end if;
   -- New teams start with 60k in HQ. Never apply this to existing games.
   p_company:=jsonb_set(jsonb_set(p_company,'{money}','60000'::jsonb),'{sharedMoney}','0'::jsonb);
   p_company:=jsonb_set(p_company,'{finances}',jsonb_build_object('revenue',0,'expenses',0,'weekExpenses',0,'trimmed',false,'transactions',jsonb_build_array(jsonb_build_object('date','Week 1','description','Starting shared company capital','amount',60000))));
   insert into ve_private.rooms(secret,company,invite_code) values(k,p_company,p_code) returning * into r;
   insert into ve_private.team_members(room_id,member_id,display_name,approved) values(r.room_id,p_member,n,true);
  else
   select * into r from ve_private.rooms where secret=k and deleted_at is null and touched>=now()-interval '90 days' for update;
   if not found then return jsonb_build_object('error','Team not found or expired'); end if;
   if r.invite_code is null then update ve_private.rooms set invite_code=p_code where room_id=r.room_id; end if;
   -- Possession of the private invitation plus verified account establishes membership.
   insert into ve_private.team_members(room_id,member_id,display_name,approved)
    values(r.room_id,p_member,n,true)
    on conflict(room_id,member_id) do update set approved=true,joined_at=now(),display_name=excluded.display_name
    where not ve_private.team_members.approved
    returning member_id into joined_member;
   if joined_member is not null then
    -- Room lock and unique membership prevent duplicate capital on repeat use.
    update ve_private.rooms set company=jsonb_set(company,'{sharedMoney}',to_jsonb(coalesce((company->>'sharedMoney')::numeric,0)+15000)),rev=rev+1,touched=now() where room_id=r.room_id returning * into r;
    delete from ve_private.team_votes where room_id=r.room_id and candidate=p_member;
   end if;
  end if;
  select * into m from ve_private.team_members where room_id=r.room_id and member_id=p_member;
  return jsonb_build_object('id',r.room_id,'approved',m.approved);
 end if;
 if p_action not in ('fetch','save','approve','reject','delete_start','delete_yes','delete_no') then return jsonb_build_object('error','Invalid action'); end if;
 -- Room lock serialises save revisions and membership votes.
 select * into r from ve_private.rooms where room_id=p_room and touched>=now()-interval '90 days' for update;
 if not found then return jsonb_build_object('error','Team unavailable'); end if;
 select * into m from ve_private.team_members where room_id=p_room and member_id=p_member;
 if found and r.deleted_at is not null then return jsonb_build_object('error','Shared company deleted'); end if;
 if not found or not m.approved then return jsonb_build_object('error','Membership approval required'); end if;
 if p_action='delete_start' then
   insert into ve_private.company_delete_polls(room_id) values(p_room) on conflict(room_id) do nothing;
 elsif p_action in ('delete_yes','delete_no') then
   select id into current_poll from ve_private.company_delete_polls where room_id=p_room;
   if current_poll is null or p_candidate is distinct from current_poll then return jsonb_build_object('error','Vote is no longer open'); end if;
   insert into ve_private.company_delete_ballots(poll_id,member_id,yes) values(current_poll,p_member,p_action='delete_yes') on conflict do nothing;
   if ((not requires_unanimous) and exists(select 1 from ve_private.company_delete_ballots b where b.poll_id=current_poll and b.yes))
    or (requires_unanimous and not exists(select 1 from ve_private.team_members t where t.room_id=p_room and t.approved and not exists(select 1 from ve_private.company_delete_ballots b where b.poll_id=current_poll and b.member_id=t.member_id and b.yes))) then
     -- Clear game data, retain private moderation records and disable chat membership.
     update ve_private.rooms set company='{}'::jsonb,deleted_at=now(),invite_code=null,rev=rev+1 where room_id=p_room;
     update ve_private.team_members set approved=false where room_id=p_room;
     delete from ve_private.company_delete_polls where room_id=p_room;
     return jsonb_build_object('deleted',true);
   elsif (requires_unanimous and exists(select 1 from ve_private.company_delete_ballots b where b.poll_id=current_poll and not b.yes))
    or not exists(select 1 from ve_private.team_members t where t.room_id=p_room and t.approved and not exists(select 1 from ve_private.company_delete_ballots b where b.poll_id=current_poll and b.member_id=t.member_id)) then
     delete from ve_private.company_delete_polls where room_id=p_room;
   end if;
 elsif p_action='save' then
  if (jsonb_typeof(p_company)='object' and jsonb_typeof(p_company->'name')='string' and jsonb_typeof(p_company->'week')='number' and jsonb_typeof(p_company->'products')='array' and octet_length(p_company::text)<=1500000) is not true then return jsonb_build_object('error','Invalid company'); end if;
  if p_expected=r.rev then
   packs:=ve_private.team_packs(p_room);
   if not ve_private.team_pack_change_allowed(r.company,p_company,packs) then
    -- Return unmodified authoritative data, including current permissions.
    p_expected:=null;
    access_changed:=true;
   else
    update ve_private.rooms set rev=rev+1,company=p_company,touched=now() where room_id=p_room returning * into r;
    p_expected:=r.rev;
   end if;
  end if;
 elsif p_action in ('approve','reject') then
  if not exists(select 1 from ve_private.team_members where room_id=p_room and member_id=p_candidate and not approved) then return jsonb_build_object('error','Request already resolved'); end if;
  if p_action='reject' then
   delete from ve_private.team_members where room_id=p_room and member_id=p_candidate and not approved;
  else
   insert into ve_private.team_votes(room_id,candidate,voter) values(p_room,p_candidate,p_member) on conflict do nothing;
   if not exists(select 1 from ve_private.team_members t where t.room_id=p_room and t.approved and not exists(select 1 from ve_private.team_votes v where v.room_id=p_room and v.candidate=p_candidate and v.voter=t.member_id)) then
    update ve_private.team_members set approved=true,joined_at=now() where room_id=p_room and member_id=p_candidate;
    update ve_private.rooms set company=jsonb_set(company,'{sharedMoney}',to_jsonb(coalesce((company->>'sharedMoney')::numeric,0)+15000)),rev=rev+1,touched=now() where room_id=p_room returning * into r;
    delete from ve_private.team_votes where room_id=p_room and candidate=p_candidate;
   end if;
  end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.member_id,'name',t.display_name,'joinedAt',t.joined_at) order by t.joined_at),'[]'::jsonb) into roster from ve_private.team_members t where t.room_id=p_room and t.approved;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.member_id,'name',t.display_name,'voted',exists(select 1 from ve_private.team_votes v where v.room_id=p_room and v.candidate=t.member_id and v.voter=p_member)) order by t.joined_at),'[]'::jsonb) into pending from ve_private.team_members t where t.room_id=p_room and not t.approved;
 select jsonb_build_object('id',d.id,'voted',exists(select 1 from ve_private.company_delete_ballots b where b.poll_id=d.id and b.member_id=p_member),'unanimous',requires_unanimous) into vote from ve_private.company_delete_polls d where d.room_id=p_room;
 return jsonb_build_object('teamRoom',r.room_id,'teamPacks',coalesce(packs,ve_private.team_packs(r.room_id)),
    'expansionBlocked',access_changed,'deleteVote',vote,'rev',r.rev,'company',case when p_expected is distinct from r.rev then r.company end,'members',roster,'pending',pending,'inviteCode',r.invite_code,'me',p_member);
end; $function$
;
revoke all on function public.ve_team_member(uuid,text,text,uuid,text,bigint,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.ve_team_member(uuid,text,text,uuid,text,bigint,jsonb,uuid) to service_role;
