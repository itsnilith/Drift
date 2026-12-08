const button = document.querySelector("#share");
const status = document.querySelector("#status");

button.addEventListener("click", async () => {
    button.disabled = true;
    try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (tab?.id === undefined || !/^https?:\/\//i.test(tab.url ?? "")) {
            status.textContent = "Apri una pagina web HTTP o HTTPS.";
            return;
        }

        const [page] = await browser.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
                const selection = window.getSelection()?.toString().trim();
                const text = selection || document.body?.innerText || "";
                return {
                    url: location.origin + location.pathname,
                    title: document.title.slice(0, 300),
                    text: text.slice(0, 24000),
                    truncated: text.length > 24000,
                };
            },
        });
        await navigator.clipboard.writeText(`@firefox\n${JSON.stringify(page.result, null, 2)}`);
        status.textContent = "Copiato. Incolla in Drift e aggiungi la tua richiesta.";
    } catch {
        status.textContent = "Firefox ha negato l’accesso a questa pagina o agli appunti.";
    } finally {
        button.disabled = false;
    }
});
