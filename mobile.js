(() => {
    const button = document.querySelector('#installApp');
    const help = document.querySelector('#installHelp');
    const status = document.querySelector('#appStatus');
    let prompt, ready = false;
    function update() {
        status.textContent = !navigator.onLine
            ? 'Offline · Regular and Practice use device saves. Reconnect for online services.'
            : ready ? 'Ready for offline solo play' : 'Preparing offline play…';
    }
    if (button) {
        button.hidden = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
        addEventListener('beforeinstallprompt', event => {
            event.preventDefault();
            prompt = event;
        });
        button.onclick = async () => {
            if (!prompt) { help.hidden = !help.hidden; return; }
            const current = prompt;
            prompt = null;
            try { await current.prompt(); } catch { help.hidden = false; }
        };
        addEventListener('appinstalled', () => { button.hidden = help.hidden = true; });
    }
    update();
    addEventListener('offline', update);
    addEventListener('online', update);
    async function prepare() {
        try {
            await navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'});
            await navigator.serviceWorker.ready;
            ready = true;
            update();
        } catch {
            status.textContent = 'Offline setup unavailable. Reopen online in a supported browser.';
        }
    }
    prepare();
})();
