// Fala com o Web Worker (app/workers/pdf-worker.js), onde roda o trabalho pesado,
// para a página nunca travar. Cancelar = encerrar o worker (ele é recriado na próxima tarefa).
import { CancelledError } from './ui.js';

let worker = null;
let seq = 0;
const pending = new Map(); // id -> { resolve, reject, onProgress }

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../workers/pdf-worker.js', import.meta.url));
  worker.onmessage = ({ data }) => {
    const job = pending.get(data.id);
    if (!job) return;
    if (data.type === 'progress') job.onProgress?.(data.done, data.total, data.label);
    else {
      pending.delete(data.id);
      if (data.type === 'done') job.resolve(data.result);
      else job.reject(new Error(data.message));
    }
  };
  worker.onerror = (e) => {
    const err = new Error('Erro interno no processamento: ' + (e.message || 'desconhecido'));
    for (const job of pending.values()) job.reject(err);
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/**
 * Executa uma operação no worker.
 * @param {string} op nome da operação
 * @param {object} payload dados
 * @param {{transfer?: Transferable[], onProgress?: Function}} [opts]
 * Os ArrayBuffers em `transfer` são MOVIDOS (não copiados) para o worker: mais rápido e sem duplicar memória.
 */
export function runTask(op, payload = {}, { transfer = [], onProgress } = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ id, op, payload }, transfer);
  });
}

/** Interrompe imediatamente tudo o que estiver rodando no worker. */
export function cancelTasks() {
  if (!worker) return;
  worker.terminate();
  worker = null;
  for (const job of pending.values()) job.reject(new CancelledError());
  pending.clear();
}
