// Conversa com o auxiliar nativo (native-host/) via Native Messaging.
// O arquivo vai em pedaços de 512 KB (base64) e o PDF volta da mesma forma.
import { CancelledError } from './ui.js';

const HOST = 'com.conversor_arquivos.office';
const CHUNK = 512 * 1024;

/** Mensagens em português para os códigos de erro do auxiliar. */
const ERRORS = {
  NOT_INSTALLED: 'O auxiliar não está instalado. Dê dois cliques em native-host\\instalar.bat (dentro da pasta da extensão).',
  FORBIDDEN: 'O auxiliar recusou esta extensão (ID diferente). Rode o instalar.bat novamente.',
  HOST_CRASH: 'O auxiliar fechou inesperadamente. Rode o instalar.bat para verificar (pode ser bloqueio do PowerShell ou antivírus).',
  NO_SOFFICE: 'LibreOffice não encontrado. Instale-o (libreoffice.org) ou coloque o LibreOffice Portable em native-host\\libreoffice.',
  BAD_EXT: 'Formato não suportado.',
  EMPTY: 'O arquivo está vazio.',
  TOO_BIG: 'Arquivo grande demais (limite: 200 MB).',
  TIMEOUT: 'O LibreOffice demorou mais de 3 minutos e a conversão foi interrompida.',
  CONVERT_FAILED: 'O LibreOffice não conseguiu converter (arquivo protegido por senha, corrompido ou formato inválido).',
  PROTOCOL: 'Falha de comunicação com o auxiliar.',
  INTERNAL: 'Erro interno no auxiliar.',
};

/** Converte o erro (em inglês) do Chrome num NativeError. */
function chromeError(msg = '') {
  if (/not found/i.test(msg)) return new NativeError('NOT_INSTALLED');
  if (/forbidden/i.test(msg)) return new NativeError('FORBIDDEN');
  return new NativeError('HOST_CRASH', msg);
}

export class NativeError extends Error {
  constructor(code, detail = '') {
    const extra = !detail ? '' : code === 'BAD_EXT' ? ` (.${detail})` : ` (${detail})`;
    super((ERRORS[code] || ERRORS.INTERNAL) + extra);
    this.code = code;
  }
}

/** true quando a página está rodando como extensão (fora dela não há Native Messaging). */
export const nativeSupported = () => !!globalThis.chrome?.runtime?.sendNativeMessage;

/** Verifica se o auxiliar está instalado e se achou o LibreOffice. */
export function ping() {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendNativeMessage(HOST, { cmd: 'ping' }, (resp) => {
      const err = chrome.runtime.lastError;
      if (err) return reject(chromeError(err.message));
      resolve(resp); // { version, soffice, source }
    });
  });
}

function toBase64(u8) {
  if (u8.toBase64) return u8.toBase64();
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

const MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const MAX_RESULT = 400 * 1024 * 1024; // recusa respostas absurdas do auxiliar

/** "1.10.0" >= "1.2.0"? */
export function versionAtLeast(v, min) {
  const a = String(v).split('.').map(Number), b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return true;
}

/**
 * Converte um arquivo usando o LibreOffice pelo auxiliar.
 * @param {File} file
 * @param {{target?: 'pdf'|'docx', excelOnePage?: boolean}} options  pdf = Office -> PDF; docx = PDF -> Word
 * @param {{onUpload?:(f:number)=>void, onConverting?:()=>void, onDownload?:(f:number)=>void}} cb  (f = fração 0..1)
 * @returns {{promise: Promise<Blob>, cancel: () => void}}
 */
export function convertWithHelper(file, options, cb = {}) {
  const target = options.target === 'docx' ? 'docx' : 'pdf';
  let port, finished = false, cancel;
  const promise = new Promise((resolve, reject) => {
    const parts = [];
    let expected = 0, got = 0, offset = 0;

    const fail = (err) => { if (finished) return; finished = true; try { port.disconnect(); } catch {} reject(err); };
    cancel = () => fail(new CancelledError()); // desconectar faz o Chrome encerrar o auxiliar

    async function sendNext() {
      if (offset >= file.size) { port.postMessage({ cmd: 'end' }); return; }
      const slice = new Uint8Array(await file.slice(offset, offset + CHUNK).arrayBuffer());
      offset += slice.length;
      // o formato exato {"cmd":"chunk","data":"..."} é lido por um caminho rápido no auxiliar
      if (!finished) port.postMessage({ cmd: 'chunk', data: toBase64(slice) });
    }

    port = chrome.runtime.connectNative(HOST);
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError;
      if (!finished) fail(chromeError(err?.message));
    });
    port.onMessage.addListener((m) => {
      if (finished) return;
      switch (m.type) {
        case 'ready': sendNext().catch(fail); break;
        case 'ack': cb.onUpload?.(m.received / file.size); sendNext().catch(fail); break;
        case 'converting': cb.onConverting?.(); break;
        case 'result':
          if (!Number.isSafeInteger(m.size) || m.size <= 0 || m.size > MAX_RESULT) { fail(new NativeError('PROTOCOL', 'tamanho de resultado inválido')); break; }
          expected = m.size; cb.onDownload?.(0); break;
        case 'chunk': {
          if (!expected || typeof m.data !== 'string') { fail(new NativeError('PROTOCOL', 'dados fora de ordem')); break; }
          const u8 = fromBase64(m.data);
          parts.push(u8); got += u8.length;
          if (got > expected) { fail(new NativeError('PROTOCOL', 'resultado maior que o informado')); break; }
          cb.onDownload?.(expected ? got / expected : 0);
          break;
        }
        case 'done':
          finished = true;
          port.disconnect();
          if (got !== expected) reject(new NativeError('PROTOCOL', 'arquivo incompleto'));
          else resolve(new Blob(parts, { type: MIME[target] }));
          break;
        case 'error': fail(new NativeError(String(m.code), String(m.detail || '').slice(0, 300))); break;
        default: fail(new NativeError('PROTOCOL', 'mensagem inesperada'));
      }
    });
    port.postMessage({ cmd: 'begin', name: file.name, size: file.size, options: { target, excelOnePage: !!options.excelOnePage } });
  });
  return { promise, cancel };
}

/** Compatibilidade com a Fase 2. */
export const convertToPdf = (file, options, cb) => convertWithHelper(file, { ...options, target: 'pdf' }, cb);
