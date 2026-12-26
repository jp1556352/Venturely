-- Synthetic identities only. Roll back all test state even on success.
do $test$
declare
    a uuid := gen_random_uuid();
    b uuid := gen_random_uuid();
    guest uuid := gen_random_uuid();
    outsider uuid := gen_random_uuid();
    code text := replace(gen_random_uuid()::text,'-','');
    team uuid;
    other_team uuid;
    bare jsonb := '{"name":"Test-MP","week":1,"products":[],"strategy":{}}'::jsonb;
    result jsonb;
    proposal jsonb;
    initial_rev bigint;
    pack text;
    field text;
begin
    begin
        if has_function_privilege('anon','public.ve_team_member(uuid,text,text,uuid,text,bigint,jsonb,uuid)','execute')
            or has_function_privilege('authenticated','public.ve_team_member(uuid,text,text,uuid,text,bigint,jsonb,uuid)','execute')
            or has_function_privilege('authenticated','public.ve_expansion_access(uuid,boolean)','execute')
            or has_table_privilege('authenticated','ve_private.expansion_ownerships','insert')
            or has_table_privilege('anon','ve_private.expansion_ownerships','select')
        then raise exception 'Unexpected client access'; end if;

        team:=(public.ve_team_member(a,'Owner','create',null,code,null,bare)->>'id')::uuid;
        other_team:=(public.ve_team_member(guest,'Guest','create',null,replace(gen_random_uuid()::text,'-',''),null,bare)->>'id')::uuid;
        if team is null or other_team is null then raise exception 'Room creation failed'; end if;
        perform public.ve_team_member(guest,'Guest','join',null,code);
        perform public.ve_team_member(b,'Second','join',null,code);
        insert into ve_private.expansion_test_grants(member_id,pack_id,expires_at) values (guest,'africa',now()+interval '1 hour');
        insert into ve_private.expansion_ownerships(member_id,pack_id,source) values
            (a,'asia','verified_purchase'),(a,'careers','verified_purchase'),
            (b,'asia','verified_purchase'),(b,'corporate-empire','verified_purchase'),
            (outsider,'europe','verified_purchase');
        result:=public.ve_team_member(guest,'Guest','fetch',team);
        if result->'teamPacks' is distinct from '["asia","careers","corporate-empire"]'::jsonb or result->>'teamRoom' is distinct from team::text
          or result#>>'{company,sharedMoney}' is distinct from '30000' then raise exception 'Incorrect shared packs or capital'; end if;
        initial_rev:=(result->>'rev')::bigint;
        proposal:=jsonb_set(result->'company','{strategy}','{"careerMode":{"version":1},"corporate":{"grantClaimed":true}}'::jsonb);
        if public.ve_expansion_access(guest,false)->'owned' is distinct from '[]'::jsonb or public.ve_expansion_access(guest,false)->'test' is distinct from '[]'::jsonb then raise exception 'Personal access leaked'; end if;
        if public.ve_team_member(guest,'Guest','fetch',other_team)->'teamPacks' is distinct from '[]'::jsonb then raise exception 'Cross-team leak'; end if;
        if not (public.ve_team_member(outsider,'Outsider','fetch',team) ? 'error') then raise exception 'Outsider received access'; end if;
        if not (public.ve_team_member(guest,'Guest','create',null,replace(gen_random_uuid()::text,'-',''),null,proposal) ? 'error') then raise exception 'Imported career via room creation'; end if;
        result:=public.ve_team_member(guest,'Guest','save',other_team,null,(public.ve_team_member(guest,'Guest','fetch',other_team)->>'rev')::bigint,proposal);
        if result->>'expansionBlocked' is distinct from 'true' then raise exception 'Imported career via room save'; end if;
        result:=public.ve_team_member(guest,'Guest','save',team,null,initial_rev,proposal);
        if (result->>'rev')::bigint is distinct from initial_rev+1 then raise exception 'Authorised save failed'; end if;
        result:=public.ve_team_member(guest,'Guest','save',team,null,initial_rev+1,jsonb_set(proposal,'{strategy,corporate,grantClaimed}','false'));
        if result->>'expansionBlocked' is distinct from 'true' then raise exception 'Grant reset'; end if;
        update ve_private.team_members set approved=false where room_id=team and member_id=a;
        result:=public.ve_team_member(guest,'Guest','save',team,null,initial_rev+1,jsonb_set(proposal,'{strategy,careerMode,week}','99'));
        if result->'teamPacks' is distinct from '["asia","corporate-empire"]'::jsonb or result->>'expansionBlocked' is distinct from 'true'
            or result->'company' is distinct from proposal then raise exception 'Revocation or asset preservation failed'; end if;
        delete from ve_private.expansion_ownerships where member_id=b;
        result:=public.ve_team_member(guest,'Guest','save',team,null,initial_rev+1,jsonb_set(proposal,'{week}','2'));
        if result->'teamPacks' is distinct from '[]'::jsonb or (result->>'rev')::bigint is distinct from initial_rev+2 then raise exception 'Base save after revocation failed'; end if;
        for pack,field in select * from (values
            ('europe','europeCities'),
            ('asia','asiaCities'),
            ('north-america','northAmericaCities'),
            ('south-america','southAmericaCities'),
            ('africa','africaCities'),
            ('oceania','oceaniaCities'),
            ('antarctica','antarcticaCities'),
            ('antarctica','antarctica'),
            ('careers','career'),
            ('careers','careerMode'),
            ('industrial-revolution','industrial'),
            ('financial-district','financial'),
            ('corporate-empire','corporate')
        ) as f(p,k) loop
            proposal:=jsonb_set(bare,array['strategy',field],'["progress"]'::jsonb);
            if ve_private.team_pack_change_allowed(bare,proposal,array[]::text[]) or
              not ve_private.team_pack_change_allowed(bare,proposal,array[pack]) then raise exception 'Unexpected pack guard for %',pack; end if;
        end loop;
        raise exception using errcode='Z0001', message='Rollback synthetic fixtures';
    exception when sqlstate 'Z0001' then null;
    end;
    if exists(select 1 from ve_private.team_members where member_id in (a,b,guest))
       or exists(select 1 from ve_private.expansion_ownerships where member_id in (a,b,outsider))
    then raise exception 'Synthetic data survived rollback'; end if;
end;
$test$;
select 'Scoped sharing and rollback passed' as result;
