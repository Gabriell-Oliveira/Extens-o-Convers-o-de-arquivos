# Conversor de Arquivos (extensão do Chrome)

Ferramentas de PDF e imagem que rodam **100% no seu computador**. Nenhum arquivo é enviado para a internet.

**Fase 1 (pronta):** converter imagens (JPG/PNG/WebP) · imagem → PDF · PDF → imagem · juntar · dividir · girar · comprimir · assinar PDF.
**Fase 2 (pronta):** Word/Excel/PowerPoint → PDF com o LibreOffice, via programa auxiliar local (veja a [seção 6](#6-fase-2-word-excel-e-powerpoint-para-pdf)).
**Fase 3 (pronta):** PDF → Word (editável ou visual) e PDF → Excel, com resultado **aproximado** (veja a [seção 7](#7-fase-3-pdf-para-word-e-excel)).
**Segurança:** veja a [seção 8](#8-segurança).

---

## 1. Instalação (passo a passo)

1. Copie a pasta `conversor-de-arquivos` para um lugar fixo, por exemplo `C:\Ferramentas\conversor-de-arquivos`.
   *(Se você mover a pasta depois, é só recarregar a extensão. O ID continua o mesmo graças à `key` do manifest.)*
2. No Chrome, abra **`chrome://extensions`**.
3. Ligue **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** e escolha a pasta `conversor-de-arquivos` (a que contém o `manifest.json`).
5. A extensão aparece com o ID **`jkhladaafcmckibfiiblblllifjddbjb`**.
6. Clique no ícone de quebra-cabeça 🧩 da barra do Chrome e **fixe** o "Conversor de Arquivos".
7. Clique no ícone. Uma aba nova abre com as ferramentas.

**Para atualizar** depois de mudar algum arquivo, vá em `chrome://extensions` e clique em ↻ no cartão da extensão. Depois recarregue a aba do conversor.

> O Chrome pode mostrar o aviso "Desative extensões no modo de desenvolvedor". Isso é normal para extensões instaladas manualmente; basta fechar o aviso.

---

## 2. Permissões: **só uma** (`nativeMessaging`)

O `manifest.json` tem `"permissions": ["nativeMessaging"]`.

**`nativeMessaging`** (Fase 2) permite à extensão conversar **apenas** com programas auxiliares que se registraram e que autorizaram explicitamente este ID de extensão. Ela não dá acesso a outros programas, sites ou arquivos. Ao recarregar a extensão, o Chrome pode mostrar o aviso "Comunicar-se com aplicativos nativos cooperativos".

O resto funciona sem permissão:

| O quê | Como funciona sem permissão |
|---|---|
| Abrir a aba ao clicar no ícone | `chrome.tabs.create` não exige a permissão `tabs` |
| Ler seus arquivos | Só os que **você** escolhe ou arrasta (`<input type="file">`) |
| Salvar o resultado | Link de download de um Blob local, sem a permissão `downloads` |
| Acesso à internet | **Bloqueado** pelo CSP: `connect-src 'self'` (a página só acessa arquivos da própria extensão). Detalhes na [seção 8](#8-segurança) |

Outros itens do manifest:
- `'wasm-unsafe-eval'` no CSP permite ao pdf.js usar seus decodificadores WebAssembly **locais** (imagens JPEG 2000/JBIG2 de PDFs escaneados). Ele não permite rodar código baixado da internet.
- `key` fixa o ID da extensão. O auxiliar da Fase 2 só aceita conexões desse ID, que é o mesmo em qualquer PC.

---

## 3. Como testar cada função

A pasta `arquivos-de-teste/` traz arquivos prontos (pode apagá-la depois):

| Arquivo | Para quê |
|---|---|
| `exemplo-3-paginas.pdf` | PDF pequeno; a **página 2 já está girada 90°** (bom teste de rotação/assinatura) |
| `exemplo-5-paginas.pdf` | para juntar/dividir |
| `foto-paisagem.jpg` | foto horizontal |
| `imagem-transparente.png` | PNG com fundo transparente |
| `pagina-escaneada.png` | imagem grande (2480×3508, tamanho A4 a 300 DPI) que simula um escaneamento |
| `relatorio-com-tabela.pdf` | relatório de 2 páginas com título, parágrafos e tabela, para a Fase 3 (PDF → Word/Excel) |

### Converter imagem
1. Arraste `imagem-transparente.png` e `foto-paisagem.jpg`.
2. Escolha **JPG**, qualidade 85% e "Lado maior até 800px".
3. **Esperado:** download de `imagens-convertidas.zip` com 2 JPGs. O fundo transparente vira branco, a foto passa a ter 800 px de largura e a tela mostra o tamanho antes e depois.
4. Com uma imagem só, o download é o arquivo direto, sem ZIP.

### Imagem para PDF
1. Arraste as 3 imagens de teste e reordene pelas setas ↑↓ ou arrastando pelo ⋮⋮.
2. Use "A4 (orientação automática)" com margem pequena.
3. **Esperado:** `imagens.pdf` em que a foto horizontal fica numa página A4 **deitada** e as outras em A4 em pé.

### PDF para imagem
1. Abra `exemplo-3-paginas.pdf`, escolha JPG, 150 DPI e, em Páginas, digite `2`.
2. **Esperado:** `exemplo-3-paginas-pagina-2.jpg` com 1753×1240 px, na horizontal porque a página é girada.
3. Com o campo Páginas vazio, sai um ZIP com todas as páginas.

### Juntar PDF
1. Arraste os dois PDFs de exemplo e troque a ordem.
2. **Esperado:** `pdf-unido.pdf` com 8 páginas na ordem escolhida.

### Dividir PDF
1. Abra `exemplo-5-paginas.pdf`.
2. Teste os três modos:
   - **Cada página em um arquivo** gera um ZIP com 5 PDFs.
   - **Um arquivo por intervalo**, com `1-2, 4-`, gera um ZIP com 2 PDFs (páginas 1–2 e 4–5).
   - **Extrair páginas**, com `1, 3, 5`, gera um único PDF de 3 páginas.
3. Teste um erro: digite `1-9`. Deve aparecer a mensagem "fora do documento (que tem 5 páginas)".

### Girar PDF
1. Abra `exemplo-3-paginas.pdf`. Aparecem as miniaturas das páginas.
2. Clique ⟳ na página 1, ou use "Girar todas". A miniatura gira na hora.
3. Clique **Aplicar e baixar**. **Esperado:** no `…-girado.pdf`, a página 1 aparece deitada.

### Comprimir PDF
1. Primeiro gere um PDF "pesado": em **Imagem para PDF**, use `pagina-escaneada.png` 2 ou 3 vezes (≈2 MB).
2. **Básica:** em PDFs como esse o ganho costuma ser pequeno ou nenhum. Nesse caso a extensão **avisa e não baixa** um arquivo igual ou maior que o original.
3. **Máxima / Forte:** no teste, o arquivo caiu de 2,1 MB para 345 KB (−84%). Abra o resultado e note que o texto não é mais selecionável, que é o preço desse modo.

### Assinar PDF
1. Abra `exemplo-3-paginas.pdf`.
2. Crie a assinatura de um destes jeitos:
   - **Desenhar:** assine com o mouse. Dá para escolher cor e espessura.
   - **Digitar:** digite seu nome e escolha o estilo de fonte (fontes cursivas do Windows).
   - **Imagem:** envie a foto de uma assinatura em papel branco. "Remover fundo branco" deixa o fundo transparente.
3. Clique **＋ Colocar na página**. Arraste para mover e use o quadradinho azul para redimensionar (a proporção é mantida). O ✕ remove.
4. Vá para a página 2, que é girada, e coloque outra assinatura.
5. "Repetir as desta página em todas" serve para rubricar todas as páginas.
6. Clique **Aplicar e baixar PDF**. **Esperado:** cada assinatura aparece exatamente onde foi posicionada, em pé, inclusive na página girada.

### Barra de progresso e cancelamento
- Em **Imagem para PDF**, adicione `pagina-escaneada.png` umas 10 vezes e clique em Gerar.
- A barra mostra "Imagem X de 10". A página continua respondendo: dá para rolar e passar o mouse nos botões.
- Clique **Cancelar**. O processamento para na hora e aparece "Operação cancelada".

---

## 4. Como funciona por dentro (para estudar)

```
conversor-de-arquivos/
├─ manifest.json            MV3, só nativeMessaging, CSP restrito, key fixa
├─ background.js            só abre a aba ao clicar no ícone
├─ app/
│  ├─ index.html, style.css interface (tema claro/escuro automático)
│  ├─ js/main.js            cartões e navegação por #hash; cada ferramenta só carrega ao ser aberta
│  ├─ js/ui.js              h() (cria elementos), área de soltar, lista reordenável, progresso, download
│  ├─ js/job.js             runJob(): abre o progresso, liga o Cancelar e trata erros
│  ├─ js/worker-client.js   envia tarefas ao Web Worker (ArrayBuffers são transferidos, não copiados)
│  ├─ js/pdfjs.js           carrega o pdf.js sob demanda e renderiza páginas
│  ├─ js/pdf-pick.js        seletor de 1 PDF; thumbs.js: miniaturas sob demanda
│  ├─ js/zip.js             gerador de ZIP próprio (~70 linhas, sem biblioteca)
│  ├─ js/ranges.js          interpreta "1-3, 5, 8-"
│  ├─ tools/*.js            uma ferramenta por arquivo
│  └─ workers/pdf-worker.js pdf-lib e conversão de imagens FORA da thread da página
│     js/native.js          conversa com o auxiliar nativo (Fases 2 e 3)
│     js/pdf-layout.js      lê o texto do PDF com posições e reconstrói parágrafos e tabelas (Fase 3)
│     js/ooxml.js           gera .docx e .xlsx do zero (XML + o zip.js), sem biblioteca (Fase 3)
├─ native-host/             auxiliar do Windows (Fase 2), detalhado na seção 6
├─ lib/                     pdf-lib 1.17.1 (MIT) e pdf.js 6.5.438 (Apache 2.0), copiados do npm, com licenças
│                           e CHECKSUMS.txt (SHA-256 de cada arquivo)
└─ arquivos-de-teste/
```

**Por que não trava:**
- Juntar, dividir, girar, comprimir, montar PDFs e converter imagens rodam no **Web Worker**.
- A renderização de páginas (pdf.js) acontece **uma página por vez**, devolvendo o controle ao navegador entre elas.
- As miniaturas só são desenhadas quando aparecem na tela.
- "Imagem para PDF" e a compressão máxima enviam **uma imagem por vez** ao worker, sem carregar tudo na memória.
- O botão Cancelar encerra o worker na hora.

**Tamanho total:** cerca de 3,6 MB, dos quais ≈3,5 MB são as bibliotecas. O pdf.js só é carregado quando uma ferramenta precisa dele.

---

## 5. Limitações conhecidas (Fase 1)

- **PDF com senha:** não é suportado. A extensão mostra um aviso.
- **Compressão sem perder o texto:** no navegador o ganho é pequeno. Compressão forte mantendo o texto exige o Ghostscript, que pode entrar no auxiliar da Fase 2.
- **Fontes asiáticas não embutidas (CJK):** podem aparecer erradas em PDF → imagem, porque os `cmaps` do pdf.js (+1,5 MB) foram omitidos para manter a extensão leve.
- **Assinatura visual:** é uma imagem carimbada no PDF, como no iLovePDF gratuito. **Não** é uma assinatura digital com certificado (ICP-Brasil/gov.br).

---

## 6. Fase 2: Word, Excel e PowerPoint para PDF

### 6.1 Como funciona
Uma extensão não pode executar programas do Windows. A ponte oficial do Chrome para isso é o **Native Messaging**:

```
Página da extensão ──connectNative──► Chrome inicia native-host\conversor_host.bat
        ▲                                   │ (stdin/stdout: 4 bytes de tamanho + JSON)
        │                                   ▼
        └──── PDF em pedaços de 512 KB ◄── conversor_host.ps1 ──► soffice.exe --headless --convert-to pdf
```

1. O `instalar.bat` cria `com.conversor_arquivos.office.json`, que diz **qual programa** abrir e **qual extensão** pode usá-lo. Depois grava o caminho desse JSON no Registro, em `HKCU\Software\Google\Chrome\NativeMessagingHosts\…` e na chave equivalente do Edge. Não pede administrador.
2. A extensão não sabe o caminho do seu arquivo no disco, então envia o **conteúdo** em pedaços de 512 KB. O auxiliar confirma cada pedaço, e isso move a barra de "Enviando".
3. O auxiliar salva o arquivo numa pasta temporária própria (`%TEMP%\conversor-office\jobs\…`) e chama o LibreOffice com um **perfil separado**, para não conflitar com um LibreOffice que você esteja usando.
4. O PDF volta em pedaços, porque o Chrome limita cada mensagem a 1 MB. A pasta temporária é apagada no fim.

**Segurança do auxiliar:** veja a [seção 8.3](#83-auxiliar-e-libreoffice).

### 6.2 Instalação (uma vez em cada PC e usuário do Windows)
1. Tenha o **LibreOffice** de um destes jeitos:
   - **Instalado:** baixe em https://www.libreoffice.org/download/ e instale normalmente; ou
   - **Portable (dentro da pasta, nada para instalar):** baixe o "LibreOffice Portable" em https://portableapps.com/apps/office/libreoffice_portable. Durante a instalação, escolha como destino a pasta `native-host\libreoffice`. O resultado deve ser `native-host\libreoffice\App\libreoffice\program\soffice.exe` ou `native-host\libreoffice\LibreOfficePortable\App\…`. O auxiliar encontra os dois.
   - Se existirem os dois, o auxiliar usa o **Portable**.
2. Dê dois cliques em **`native-host\instalar.bat`**. Ele mostra:
   - `[OK] Registrado para o Google Chrome` e `[OK] Registrado para o Microsoft Edge`;
   - se encontrou o LibreOffice e qual;
   - `[OK] Autoteste do auxiliar: respondeu (versão 1.1.0)`.
3. Em `chrome://extensions`, clique em ↻ na extensão, porque a nova permissão precisa ser carregada. Na primeira vez, **feche e abra o Chrome** para ele ler o Registro.
4. Abra **Word/Excel/PowerPoint para PDF**. O painel de status deve mostrar ✅ ✅.

**Para remover:** use `native-host\desinstalar.bat`, que apaga as chaves do Registro, o JSON e a pasta temporária.

**Se mover a pasta da extensão de lugar:** rode o `instalar.bat` de novo, porque o Registro guarda o caminho antigo.

### 6.3 Como testar
Use documentos seus, de verdade: um `.docx`, um `.xlsx` e um `.pptx`.

1. **Status:** o painel do topo mostra "Auxiliar instalado" e "LibreOffice … encontrado" com o caminho.
2. **Word:** arraste um `.docx` e clique em Converter. A barra mostra "Enviando… → LibreOffice convertendo… → Recebendo o PDF…" e baixa `nome.pdf`. A **primeira** conversão demora uns 5–10 s, porque o LibreOffice está iniciando.
3. **Vários arquivos:** arraste `.docx`, `.xlsx` e `.pptx` juntos. Eles são convertidos um por vez e baixados num `documentos-pdf.zip`.
4. **Excel largo:** converta uma planilha larga sem e com "cada aba em uma única página" e compare os PDFs. A opção exige LibreOffice 7.4+.
5. **Cancelar:** durante "LibreOffice convertendo…", clique em Cancelar. Deve aparecer "Operação cancelada" e nenhum download.
6. **Erros:**
   - Rode o `desinstalar.bat` e clique em "Verificar novamente". Deve aparecer "Auxiliar não disponível" com as instruções.
   - Rode o `instalar.bat` para voltar ao normal.
   - Um arquivo `.docx` protegido por senha deve dar a mensagem "O LibreOffice não conseguiu converter…".

**Diagnóstico:** o auxiliar grava um log em `%TEMP%\conversor-office\auxiliar.log` com a extensão, o tamanho, o filtro usado e o resultado de cada conversão. Por privacidade, **nomes de arquivos e caminhos não são gravados**. O log se renova sozinho ao passar de 512 KB.

### 6.4 Formatos aceitos
Word: doc, docx, odt, rtf, txt · Excel: xls, xlsx, ods, csv · PowerPoint: ppt, pptx, odp.

### 6.5 Levar para outro PC
1. Compacte a pasta `conversor-de-arquivos` (com ou sem o LibreOffice Portable dentro) e leve.
2. No outro PC, extraia num lugar fixo e carregue em `chrome://extensions` > **Carregar sem compactação**.
3. Rode `native-host\instalar.bat`. O registro vale por PC e por usuário do Windows: cada usuário precisa rodar uma vez.
4. Se não levou o Portable, instale o LibreOffice.

Limites:
- PCs de empresa podem bloquear o modo de desenvolvedor ou scripts PowerShell por política.
- A Fase 2 só funciona no Windows.

### 6.6 Arquivos do auxiliar
```
native-host/
├─ conversor_host.bat / .ps1   o auxiliar (o Chrome inicia o .bat, que chama o PowerShell)
├─ comum.ps1                   procura o LibreOffice; nomes e chaves do Registro
├─ instalar.bat / .ps1         registra no Chrome e no Edge e faz o autoteste
├─ desinstalar.bat / .ps1      remove tudo
├─ com.conversor_arquivos.office.json   (criado pelo instalador)
└─ libreoffice/                (opcional: LibreOffice Portable)
```
Os `.ps1` estão salvos em UTF-8 **com BOM**: sem isso, o PowerShell 5.1 do Windows estraga os acentos. Se editar, mantenha a codificação.

---

## 7. Fase 3: PDF para Word e Excel

Abra **PDF para Word/Excel**, escolha o PDF e o formato em **Converter para**.

> **Seja realista:** um PDF guarda "letra X na posição Y", não parágrafos, tabelas ou colunas. Toda conversão de PDF para Word/Excel, inclusive a de sites pagos, **reconstrói** a estrutura por estimativa. O resultado é um bom ponto de partida, mas sempre precisa de revisão.

### 7.1 Os três modos

| Modo | Onde roda | O que entrega | Melhor para |
|---|---|---|---|
| **Word editável** | no navegador (offline) | texto corrido com títulos, negrito, itálico, quebras de página e **tabelas de verdade** | editar o conteúdo: contratos, relatórios, textos |
| **Word visual (LibreOffice)** | auxiliar da Fase 2 | aparência parecida com o PDF (posições, imagens), mas cada bloco vira uma **caixa de texto** | só ajustar um detalhe sem mudar o visual |
| **Excel** | no navegador (offline) | cada linha do PDF vira uma linha e as colunas alinhadas viram colunas. Opção: uma aba por página ou tudo em uma aba | extratos, relatórios e tabelas para somar e filtrar |

Como o **Word editável** decide a estrutura (`js/pdf-layout.js`):
- **Linhas:** letras com a mesma altura de base.
- **Parágrafos:** linhas seguidas com mesmo tamanho de letra e espaçamento normal são unidas; hífens de fim de linha ("infor-" + "mação") são removidos.
- **Títulos:** texto ≥ 1,6× o tamanho do corpo vira Título 1; ≥ 1,2× vira Título 2. Assim o painel de navegação do Word funciona.
- **Tabelas:** 2 ou mais linhas seguidas com blocos de texto alinhados nas mesmas colunas.
- **Artigos em 2 colunas:** são lidos coluna por coluna, em vez de linha atravessada.

No **Excel**, números no formato brasileiro viram **números de verdade**:
- `1.234,56` vira 1234,56;
- `R$ 45,90` vira 45,90 com formato de moeda;
- `12,5%` vira 0,125 com formato de porcentagem;
- `(100,00)` vira −100.

Códigos como CPF, CEP e números com zero à esquerda **continuam texto**, para não perder dígitos.

### 7.2 Limitações
- **PDF escaneado** (foto do papel) não tem texto. A extensão avisa: seria preciso **OCR**, que esta versão não faz.
- **Imagens, cores de fundo, cabeçalhos e rodapés** não entram no Word editável. Use o Word visual se precisar deles.
- **Tabelas sem linhas alinhadas** (células com texto em várias linhas, células mescladas) podem sair quebradas em linhas extras.
- **Layouts complexos** (revistas, folhetos, 3+ colunas) saem com a ordem de leitura imperfeita.
- O **Word visual** depende do LibreOffice (e do auxiliar versão 1.1.0+). Para PDFs com muitas páginas, pode levar minutos.

### 7.3 Como testar (com `arquivos-de-teste/relatorio-com-tabela.pdf`)
1. **Word editável:** converta e abra o `.docx` no Word ou LibreOffice. Esperado:
   - título centralizado;
   - "1. Resumo" e "2. Tabela de produtos" como títulos (aparecem no painel de navegação);
   - 2 parágrafos inteiros, sem quebras no meio da frase;
   - uma **tabela 3×6** com cabeçalho e linha Total em negrito;
   - "3. Observacoes" começando na **página 2**.
2. **Excel (uma aba por página):** esperado:
   - abas "Página 1" e "Página 2";
   - Produto / Qtd / Valor em colunas A, B e C;
   - clique em uma célula de Valor: a barra de fórmulas mostra um **número** (ex.: 1234,56), não texto. Teste `=SOMA(C11:C14)`: deve dar **1.494,46**, igual ao Total.
3. **Excel (tudo em uma aba):** mesmo conteúdo, numa aba só.
4. **Word visual:** com o auxiliar instalado. Esperado: um `.docx` com o mesmo visual do PDF, incluindo as colunas Qtd e Valor alinhadas à direita.
5. **PDF escaneado:**
   - use **Imagem para PDF** com `pagina-escaneada.png`;
   - tente converter esse PDF para Word;
   - esperado: aviso de que o PDF não tem texto selecionável.
6. **Sem o auxiliar:** rode o `desinstalar.bat` e escolha Word visual. Esperado: ❌ com o motivo e o botão desativado. Os outros dois modos continuam funcionando offline. Depois rode o `instalar.bat` de novo.

---

## 8. Segurança

Resumo: **o conversor não acessa a internet, não executa nada que venha de um arquivo e não guarda seus dados.**

### 8.1 Na extensão (CSP e código)
O `manifest.json` define uma **Política de Segurança de Conteúdo (CSP)** restritiva. O Chrome bloqueia tudo que não esteja liberado:

| Regra | Efeito |
|---|---|
| `default-src 'self'` | por padrão, só arquivos da própria extensão |
| `script-src 'self' 'wasm-unsafe-eval'` | só os scripts da pasta da extensão. Nada de `eval`, script inline ou script da internet. O WebAssembly local do pdf.js é permitido |
| `connect-src 'self'` | **nenhuma** conexão de rede para fora |
| `style-src 'self'` | só o `style.css`; nada de CSS injetado |
| `img-src` / `font-src` com `blob:` e `data:` | imagens e fontes geradas **localmente** (miniaturas, fontes embutidas em PDFs) |
| `object-src`, `frame-src`, `media-src 'none'` | sem plugins, iframes ou mídia |
| `frame-ancestors`, `form-action`, `base-uri 'none'` | nenhum site consegue embutir a página da extensão; sem envio de formulários ou troca da URL base |

No código:
- **Nada de `innerHTML`:** todo texto, inclusive o **nome dos seus arquivos**, entra na tela como texto puro. Um arquivo chamado `<img onerror=…>.pdf` aparece como texto e não executa nada (testado).
- **Bomba de descompressão:** um PNG de poucos KB pode dizer que tem 50.000 × 50.000 pixels e derrubar a aba. As dimensões são lidas **no cabeçalho, antes de decodificar**, com limite de **80 megapixels** (testado). As páginas de PDF renderizadas têm limite de 24 megapixels.
- **Limite de tamanho:** imagens até 100 MB e outros arquivos até 500 MB. Isso evita travar o Chrome por falta de memória.
- **Nomes de arquivos seguros:**
  - nos downloads e dentro dos `.zip` gerados, caracteres como `\ / : * ? " < > |`, nomes reservados (`CON`, `NUL`…) e `../` são trocados;
  - isso impede que um ZIP extraia arquivos fora da pasta ("zip slip").
- **PDFs são processados como dados:** o JavaScript embutido em PDFs **nunca é executado**, porque o módulo de scripts do pdf.js (`pdf.scripting`) não foi incluído. Formulários XFA estão desligados e, mesmo que algo tentasse usar `eval`, o CSP bloquearia.
- **Respostas do auxiliar validadas:** tamanho anunciado, ordem dos pedaços e limite de 400 MB. Uma resposta inesperada é descartada com erro.

### 8.2 Permissões
Só `nativeMessaging` ([seção 2](#2-permissões-só-uma-nativemessaging)). Sem acesso a abas, sites, histórico, downloads ou disco.

### 8.3 Auxiliar e LibreOffice
- **Quem pode usar:** só a extensão com o ID `jkhladaafcmckibfiiblblllifjddbjb`. O Chrome garante isso pelo `allowed_origins` do registro.
- **Nada de comandos recebidos:** o auxiliar só chama o `soffice` com parâmetros fixos. O nome do arquivo nunca entra na linha de comando: o arquivo é salvo como `entrada\documento.<ext>` numa pasta temporária exclusiva para cada conversão.
- **Validação da entrada:**
  - lista fechada de extensões;
  - nome com até 255 caracteres;
  - no máximo 200 MB;
  - mensagens com no máximo 4 MB;
  - um PDF precisa começar com `%PDF-`;
  - a ordem do protocolo é conferida.
- **LibreOffice blindado:** o perfil separado (`%TEMP%\conversor-office\perfil`) é criado com:
  - **macros desativadas** (`DisableMacrosExecution`, nível de segurança de macro "muito alto");
  - **OLE e DDE desativados** (`DisableActiveContent`): um documento não consegue rodar objetos embutidos nem puxar dados de outros programas;
  - **links externos não confiáveis bloqueados** (`BlockUntrustedRefererLinks`).
- **Tempo limite:** 3 minutos por arquivo. Depois disso, o LibreOffice é encerrado.
- **Limpeza:** a pasta temporária de cada conversão é apagada no fim, mesmo em caso de erro.
- **Privacidade do log:**
  - sem nomes de arquivo nem caminhos;
  - mensagens de erro com caminhos são ocultadas;
  - tamanho máximo de 512 KB.
- **Sem administrador:** a instalação só mexe em `HKCU` (seu usuário).

### 8.4 Bibliotecas conferidas
O pdf-lib e o pdf.js foram copiados **sem alteração** dos pacotes oficiais do npm. O arquivo `lib/CHECKSUMS.txt` lista:
- a integridade dos pacotes, que você pode comparar com `npm view pdf-lib@1.17.1 dist.integrity`;
- o SHA-256 de cada arquivo.

Para conferir no PowerShell:

```powershell
Get-ChildItem .\lib -Recurse -File -Exclude CHECKSUMS.txt | Get-FileHash -Algorithm SHA256 | Format-Table Hash, Path -AutoSize
```

### 8.5 O que continua sendo sua responsabilidade
- O **Modo do desenvolvedor** deixa você carregar qualquer extensão sem compactação. Carregue apenas pastas em que você confia.
- Quem tem acesso ao seu usuário do Windows pode alterar os arquivos da pasta. Guarde-a num lugar seu, não numa pasta compartilhada.
- A assinatura da ferramenta **Assinar PDF** é visual, **não** é uma assinatura digital com certificado.
