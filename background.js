// Service worker: a única tarefa é abrir a página do conversor ao clicar no ícone.
// chrome.tabs.create não exige a permissão "tabs".
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('app/index.html') });
});
