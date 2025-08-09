// ✅ index.js — Robô jurídico pronto para Railway (env vars, menus, delay "...", coleta 3 etapas,
// salva áudio sem transcrever, CSV, OFFICE_NUMBER opcional, palavras-chave de ENCERRAR e botões)
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');
const { Client, Buttons, LocalAuth } = require('whatsapp-web.js');
const { createObjectCsvWriter } = require('csv-writer');

// 🔹 Variáveis de ambiente (configure no Railway)
const OFFICE_NUMBER = process.env.OFFICE_NUMBER || ''; // ex.: '5581999999999@c.us'
const FORM_URL = process.env.FORM_URL || 'https://forms.gle/dn37Qv3zx2UPCLc79';

// Pastas (serão criadas no container do Railway)
if (!fs.existsSync('./csv')) fs.mkdirSync('./csv');
if (!fs.existsSync('./audios')) fs.mkdirSync('./audios');

// Delay com "..."
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function enviarMensagem(msg, texto) {
  try {
    await msg.reply('...');
    await delay(3000);
    await msg.reply(texto);
  } catch (e) {
    console.error('Erro ao enviar mensagem:', e);
  }
}

// Botões com fallback
async function enviarBotoes(msg, corpo, botoes = [], titulo = 'Opções', rodape = '') {
  try {
    if (!botoes.length) throw new Error('Sem botões');
    const btns = botoes.map((b) => ({ body: b }));
    const message = new Buttons(corpo, btns, titulo, rodape);
    await msg.reply('...');
    await delay(3000);
    await client.sendMessage(msg.from, message);
  } catch {
    const lista = botoes.length ? `\n\n${botoes.map(b => `• ${b}`).join('\n')}` : '';
    await enviarMensagem(msg, `${corpo}${lista}`);
  }
}

// Palavras-chave para ENCERRAR
const EXIT_KEYWORDS = [
  'não', 'nao', 'encerrar', 'encerrar atendimento', 'sair', 'fim', 'finalizar',
  'cancelar', 'chega', 'parar', 'stop', 'obrigado', 'obrigada'
];
function isExit(text) {
  const t = (text || '').trim().toLowerCase();
  return EXIT_KEYWORDS.some(k => t === k || t.includes(` ${k} `) || t.startsWith(k) || t.endsWith(k));
}

// CSV
const writer = createObjectCsvWriter({
  path: './csv/atendimentos.csv',
  header: [
    { id: 'numero',        title: 'Telefone' },
    { id: 'area',          title: 'Área' },
    { id: 'tipo',          title: 'Tipo' },
    { id: 'documentos',    title: 'Documentos' },
    { id: 'nome',          title: 'Nome' },
    { id: 'idade',         title: 'Idade' },
    { id: 'cidade',        title: 'Cidade' },
    { id: 'transcricao',   title: 'Áudio/Transcrição' },
    { id: 'status',        title: 'Status' },
    { id: 'data',          title: 'Data' }
  ],
  append: true
});
function salvarCSV(dados) {
  writer.writeRecords([dados]).catch(err => console.error('Erro CSV:', err));
}

// WhatsApp Client (com sessão local, compatível com Railway)
const client = new Client({
  authStrategy: new LocalAuth({ dataPath: './.wwebjs_auth' }),
  puppeteer: {
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  }
});

client.on('qr', (qr) => {
  console.log('\n=== ESCANEIE O QR ABAIXO (Railway → Logs) ===\n');
  qrcode.generate(qr, { small: true });
  console.log('\n=============================================\n');
});
client.on('ready', () => console.log('✅ Robô jurídico conectado com sucesso!'));
client.on('auth_failure', (m) => console.error('❌ Falha na autenticação:', m));
client.on('disconnected', (r) => console.log('⚠️ Desconectado:', r));
client.initialize();

// Estado
const atendimentos = {};
const labelArea = (a) => ({ '1': 'Aposentadoria', '2': 'INSS Negado', '3': 'Trabalhista', '4': 'Família' }[a] || 'N/D');

// Encerrar + CSV + notificação
async function encerrarAtendimento(msg, state, motivo = 'Encerrado pelo cliente') {
  const numero = msg.from;
  const dados = {
    numero,
    area: state?.area || '',
    tipo: state?.tipo || '',
    documentos: state?.documentos || '',
    nome: state?.nome || '',
    idade: state?.idade || '',
    cidade: state?.cidade || '',
    transcricao: state?.transcricao || (state?.audioFile ? `Áudio salvo: ${state.audioFile}` : '—'),
    status: motivo,
    data: new Date().toLocaleString('pt-BR')
  };
  salvarCSV(dados);

  await enviarMensagem(msg, `👋 Atendimento encerrado. Quando precisar, estarei por aqui.\n📆 Agende: ${FORM_URL}`);

  if (OFFICE_NUMBER) {
    try {
      const interno = [
        '🔔 **Atendimento ENCERRADO**',
        `• Número: ${numero}`,
        `• Área/Tipo: ${labelArea(state?.area)} / ${state?.tipo || 'N/D'}`,
        `• Nome: ${state?.nome || 'N/D'} | Idade: ${state?.idade || 'N/D'} | Cidade: ${state?.cidade || 'N/D'}`,
        `• Motivo: ${motivo}`,
        `• Data: ${dados.data}`
      ].join('\n');
      await client.sendMessage(OFFICE_NUMBER, interno);
    } catch (e) { console.error('Falha ao notificar escritório (encerrar):', e); }
  }

  delete atendimentos[numero];
}

// Fluxo
client.on('message', async (msg) => {
  const numero = msg.from;
  const texto = (msg.body || '').trim();
  const normalized = texto.toLowerCase();
  const nomeWhats = msg._data?.notifyName || 'cliente';

  // Encerrar a qualquer momento
  if (isExit(texto) && atendimentos[numero]) {
    return encerrarAtendimento(msg, atendimentos[numero], 'Encerrado por palavra-chave');
  }

  // Ações rápidas por texto
  if (['agendar consulta', 'agendar', 'consulta'].includes(normalized)) {
    await enviarMensagem(msg, `📆 Para agendar, acesse: ${FORM_URL}`);
  }
  if (['encerrar atendimento', 'encerrar', 'sair', 'fim', 'cancelar'].includes(normalized) && atendimentos[numero]) {
    return encerrarAtendimento(msg, atendimentos[numero], 'Encerrado por botão/texto');
  }

  // Início
  if (!atendimentos[numero]) {
    atendimentos[numero] = { etapa: 'inicio' };
    await enviarMensagem(
      msg,
      `👩‍⚖️ Olá, *${nomeWhats}*! Tudo bem com você?\n\n` +
      `Seja bem-vindo ao atendimento da Dra. Jaci Soares. Vamos garantir seus direitos da forma mais segura possível.\n\n` +
      `Digite o número correspondente à área que deseja atendimento:\n\n` +
      `1️⃣ Aposentadoria\n2️⃣ INSS Negado\n3️⃣ Direito Trabalhista\n4️⃣ Direito de Família\n5️⃣ Sair`
    );
    await enviarBotoes(msg, 'Atalhos rápidos:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
    return;
  }

  const state = atendimentos[numero];
  const etapa = state.etapa || 'inicio';

  // Menu principal
  if (etapa === 'inicio') {
    if (['1', '2', '3', '4'].includes(texto)) {
      state.area = texto;
      state.etapa = 'subarea';

      let frase = '';
      if (texto === '1') frase = '💬 Você lutou a vida inteira. Agora é hora de conquistar o que é seu. Aposentar com segurança é possível quando você escolhe o caminho certo.';
      if (texto === '2') frase = '💬 A negativa do INSS não é o fim — é um sinal para ajustar a rota com a orientação certa e buscar o que é seu por direito.';
      if (texto === '3') frase = '💬 Todo trabalhador merece respeito. Se seus direitos foram violados, a Justiça pode restaurar o que a lei garante.';
      if (texto === '4') frase = '💬 Em família, proteção e equilíbrio importam. Com apoio jurídico, dá para recomeçar com segurança.';
      await enviarMensagem(msg, frase);

      let submenu = '';
      if (texto === '1') submenu = `Qual tipo de aposentadoria?\n1️⃣ Por Idade\n2️⃣ Por Contribuição\n3️⃣ Rural\n4️⃣ BPC/LOAS\n5️⃣ Especial`;
      if (texto === '2') submenu = `Você teve o benefício negado por:\n1️⃣ Tempo de contribuição insuficiente\n2️⃣ Falta de documentos\n3️⃣ Outros`;
      if (texto === '3') submenu = `Qual situação?\n1️⃣ Rescisão\n2️⃣ Licença Remunerada\n3️⃣ Desvio de Função`;
      if (texto === '4') submenu = `Qual assunto?\n1️⃣ Divórcio\n2️⃣ Pensão Alimentícia\n3️⃣ Guarda e Visita Compartilhada`;
      await enviarMensagem(msg, submenu);
      await enviarBotoes(msg, 'A qualquer momento você pode:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
      return;
    }

    if (texto === '5') {
      return encerrarAtendimento(msg, state, 'Encerrado pelo menu (Sair)');
    }

    await enviarMensagem(msg, 'Por favor, escolha uma opção válida (1 a 5).');
    return;
  }

  // Subárea
  if (etapa === 'subarea') {
    state.tipo = texto;
    state.etapa = 'pergunta_documentos';

    let fraseSub = '';
    const area = state.area;

    if (area === '1') {
      if (texto === '1') fraseSub = '👵 Aposentadoria por idade: Homens 65/20 de contribuição; Mulheres 62/15. Vamos analisar com cuidado!';
      if (texto === '2') fraseSub = '📊 Por contribuição (regras de transição/pontos). Escolhas corretas evitam reduzir o valor do benefício.';
      if (texto === '3') fraseSub = '👨‍🌾 Rural: Homens 60 e Mulheres 55 + 15 anos comprovados. Vamos organizar as provas!';
      if (texto === '4') fraseSub = '🧓 BPC/LOAS: para 65+ ou PcD de baixa renda. Vamos conferir os requisitos.';
      if (texto === '5') fraseSub = '⚠️ Especial: exige prova de agentes nocivos (PPP/LTCAT). Documentação técnica é essencial.';
    } else if (area === '2') {
      if (texto === '1') fraseSub = '⏱️ Tempo insuficiente: podemos checar CNIS e vínculos não computados.';
      if (texto === '2') fraseSub = '📄 Falta de documentos: podemos suprir com provas e complementar o pedido.';
      if (texto === '3') fraseSub = '🧭 Outros: vamos entender o indeferimento e corrigir a rota.';
    } else if (area === '3') {
      if (texto === '1') fraseSub = '📑 Rescisão: verifique verbas, aviso prévio, FGTS e multa.';
      if (texto === '2') fraseSub = '📅 Licença remunerada é direito; punições indevidas ao retorno podem ser questionadas.';
      if (texto === '3') fraseSub = '🛠️ Desvio de função: pode gerar diferença salarial e reflexos.';
    } else if (area === '4') {
      if (texto === '1') fraseSub = '💔 Divórcio é recomeço com segurança. Vamos proteger direitos e organizar a partilha.';
      if (texto === '2') fraseSub = '👶 Pensão é direito da criança (necessidade x possibilidade).';
      if (texto === '3') fraseSub = '👨‍👩‍👧 Guarda compartilhada prioriza o melhor interesse do menor.';
    }

    if (fraseSub) await enviarMensagem(msg, fraseSub);
    await enviarBotoes(msg, `Deseja enviar seus documentos agora para análise?\nDigite *SIM* ou *NÃO*`, ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
    return;
  }

  // Pergunta documentos
  if (etapa === 'pergunta_documentos') {
    if (normalized === 'sim') {
      state.etapa = 'coleta_dados';
      const tipo = state.tipo;
      const area = state.area;
      let docs = '';

      if (area === '1') {
        if (tipo === '1' || tipo === '2') docs = 'CNIS, Carteira de Trabalho, CPF, RG';
        if (tipo === '3') docs = 'CNIS, Provas de atividade rural, CPF, RG';
        if (tipo === '4') docs = 'CNIS, CPF, RG, Laudos (se PcD), CadÚnico';
        if (tipo === '5') docs = 'PPP, LTCAT, CNIS, CPF, RG';
      } else if (area === '2') {
        docs = 'Carta de indeferimento, CNIS, CPF, RG, Carteira de Trabalho';
      } else if (area === '3') {
        if (tipo === '1') docs = 'CTPS, CNIS, TRCT, Extrato FGTS, Holerites';
        if (tipo === '2') docs = 'CTPS, Comunicações internas, Atestados/Registros de licença';
        if (tipo === '3') docs = 'CTPS, Holerites, Descrição de cargo/Provas do desvio';
      } else if (area === '4') {
        if (tipo === '1') docs = 'Certidão de casamento, Documentos pessoais, Comprovantes de bens';
        if (tipo === '2') docs = 'Certidão de nascimento dos filhos, Comprovantes de renda e despesas';
        if (tipo === '3') docs = 'Certidão de nascimento, Comprovantes de residência e vínculo';
      }

      state.documentos = docs;
      await enviarMensagem(msg, `📄 Por favor, envie os documentos abaixo:\n\n${docs}`);
      await enviarMensagem(msg, `Agora vamos preencher seus dados. Envie em mensagens separadas, nessa ordem:\n1) *Nome completo*\n2) *Idade*\n3) *Cidade*`);
      await enviarBotoes(msg, 'Atalhos:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
      return;
    }

    if (normalized === 'não' || normalized === 'nao') {
      return encerrarAtendimento(msg, state, 'Cliente optou por não enviar documentos');
    }

    await enviarMensagem(msg, `Não entendi. Responda *SIM* para enviar documentos ou *NÃO* para encerrar.`);
    return;
  }

  // Coleta 3 etapas
  if (etapa === 'coleta_dados') {
    if (!state.nome) {
      state.nome = texto.trim();
      await enviarMensagem(msg, `Perfeito, *${state.nome}*.\nAgora me diga sua *idade* (em números).`);
      await enviarBotoes(msg, 'A qualquer momento você pode:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
      return;
    }
    if (!state.idade) {
      state.idade = texto.trim();
      await enviarMensagem(msg, `Obrigado. E qual é a *cidade*?`);
      await enviarBotoes(msg, 'A qualquer momento você pode:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
      return;
    }
    if (!state.cidade) {
      state.cidade = texto.trim();
      state.etapa = 'aguardando_audio';

      await enviarMensagem(
        msg,
        `✅ *Dados recebidos!* Vamos analisar seu caso com carinho e retornar em breve.\n\n` +
        `Se quiser, envie agora um *áudio* explicando seu caso (vamos salvar e nossa equipe transcreve internamente).`
      );
      await enviarBotoes(
        msg,
        `📆 *Deseja agendar uma consulta?* Você também pode optar por encerrar agora que já registramos tudo.`,
        ['Agendar consulta', 'Encerrar atendimento'],
        'Ações'
      );
      await enviarMensagem(msg, `Preferir seguir sem áudio? Digite: *não vou enviar áudio*.`);
      return;
    }

    await enviarMensagem(msg, `Se preferir, pode enviar um *áudio* agora, ou digite *"não vou enviar áudio"*.`);
    return;
  }

  // Cliente decide não enviar áudio
  if (etapa === 'aguardando_audio' && normalized.includes('não vou enviar')) {
    state.transcricao = 'Não enviado (sem áudio)';
    return encerrarAtendimento(msg, state, 'Dados salvos sem áudio');
  }

  // Recebimento de áudio — apenas salvar
  if (msg.hasMedia && state?.etapa === 'aguardando_audio') {
    try {
      const media = await msg.downloadMedia();
      if (!media || !media.mimetype || !media.mimetype.toLowerCase().startsWith('audio/')) {
        await enviarMensagem(msg, '⚠️ O arquivo enviado não é um áudio válido. Pode tentar novamente?');
        await enviarBotoes(msg, 'Deseja:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
        return;
      }

      const mime = media.mimetype.toLowerCase();
      let ext = '.ogg';
      if (mime.includes('mpeg') || mime.includes('mp3')) ext = '.mp3';
      else if (mime.includes('wav')) ext = '.wav';
      else if (mime.includes('m4a')) ext = '.m4a';
      else if (mime.includes('ogg') || mime.includes('opus')) ext = '.ogg';

      const filename = `audio-${numero.replace(/[^0-9]/g, '')}-${Date.now()}${ext}`;
      const savePath = path.join(__dirname, 'audios', filename);
      fs.writeFileSync(savePath, Buffer.from(media.data, 'base64'));
      state.audioFile = filename;
      state.transcricao = `Áudio salvo internamente: ${filename}`;

      await enviarMensagem(
        msg,
        `🎧 Áudio recebido com sucesso! Nossa equipe fará a transcrição internamente e seguirá com a análise.\n\n` +
        `📆 Deseja agendar sua consulta? Acesse: ${FORM_URL}`
      );
      await enviarBotoes(msg, 'Escolha uma opção:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');

      if (OFFICE_NUMBER) {
        const interno = [
          '🔔 **Novo áudio salvo para transcrição**',
          `• Cliente: ${state.nome || nomeWhats} (${numero})`,
          `• Área/Tipo: ${labelArea(state.area)} / ${state.tipo || 'N/D'}`,
          `• Arquivo: ${filename}`,
          `• Pasta: audios/${filename}`,
          `• Data: ${new Date().toLocaleString('pt-BR')}`
        ].join('\n');
        try { await client.sendMessage(OFFICE_NUMBER, interno); }
        catch (e) { console.error('Falha ao notificar escritório:', e); }
      }

      return encerrarAtendimento(msg, state, 'Dados salvos com áudio');
    } catch (err) {
      console.error('Erro ao salvar áudio:', err);
      await enviarMensagem(msg, '❌ Não consegui salvar o áudio. Pode enviar novamente?');
      await enviarBotoes(msg, 'Se preferir:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
      return;
    }
  }

  // Mensagem fora do esperado
  await enviarMensagem(msg, 'Não entendi bem. Se quiser encerrar, use o botão *Encerrar atendimento* ou digite: encerrar / sair / fim.');
  await enviarBotoes(msg, 'A qualquer momento você pode:', ['Agendar consulta', 'Encerrar atendimento'], 'Ações');
});
