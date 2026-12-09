// Envolve uma tarefa longa: abre a barra de progresso, liga o botão Cancelar e trata erros.
import { progress, showError } from './ui.js';
import { cancelTasks } from './worker-client.js';

let busy = false;

/**
 * @param {string} title título do modal
 * @param {() => Promise<any>} fn a tarefa (use progress.set / progress.check dentro dela)
 * @param {{onCancel?: () => void}} [opts] ação extra ao cancelar (ex.: encerrar o auxiliar nativo)
 */
export async function runJob(title, fn, { onCancel } = {}) {
  if (busy) return;
  busy = true;
  document.querySelector('#tool-body .result')?.remove(); // tira o resultado anterior da tela
  progress.open(title, () => { cancelTasks(); onCancel?.(); });
  try {
    return await fn();
  } catch (e) {
    showError(e);
  } finally {
    progress.close();
    busy = false;
  }
}

/** Callback de progresso pronto para passar ao runTask. */
export const onProgress = (done, total, label) => progress.set(done, total, label);
