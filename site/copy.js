/** Every word on the landing page. Numbers come from the build, never from here. */

const REPO = 'https://github.com/rafaeltorresng/pr-explainer-action';
const ESSAY = 'https://geoffreylitt.com/2026/07/02/understanding-is-the-new-bottleneck';
const POST = 'https://www.linkedin.com/posts/rafaeltng_meu-gargalo-deixou-de-ser-escrever-c%C3%B3digo-ugcPost-7484288257636143104-kFCa/';
const VIDEO = 'https://rafaeltorres.dev/projects/pr-explainer/demo.mp4';

const link = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;

const en = {
  htmlLang: 'en',
  title: 'PR Explainer: understand a pull request before you approve it',
  description: 'A GitHub Action that explains each pull request on one page, with the real code beside the words and a quiz at the end.',
  nav: { overview: 'Overview', page: 'An example', idea: 'The idea', value: 'Old and new code', quiz: 'The quiz', install: 'Install', know: 'Before you use it' },
  otherLanguage: 'Português',
  skipLink: 'Skip to content',

  headline: 'Understand a pull request before you approve it.',
  lead: 'PR Explainer is a GitHub Action. For each pull request it writes one page that explains the change, shows the code beside each point, and ends with a quiz.',
  ctaInstall: 'Add it to a repository',
  ctaRead: 'Read a real page',
  terms: `${link(REPO, 'Open source')}, MIT. You bring your own AI key.`,

  pageLead: ({ seconds, cost, corrected }) => `This one explains pull request #5 of this project. DeepSeek V4.1 Flash wrote it in ${seconds} seconds, for ${cost}. We checked it and corrected ${corrected} passages by hand.`,
  corrected: (count) => `This is the example from the project page. ${count} passages were corrected by hand after a check.`,
  pageOpen: 'Open the whole page',
  pageFile: 'It is a single HTML file. It works offline and makes no network requests.',

  quote: 'Writing code is no longer my bottleneck. Understanding it is.',
  quoteBy: `Rafael Torres, who made this, in ${link(POST, 'the post that started it')}`,
  credit: `Geoffrey Litt gave the problem its name in ${link(ESSAY, 'Understanding is the new bottleneck')}. The order of the page comes from his <code>explain-diff</code> skill: background, intuition, code, quiz.`,
  storyDiff: (lines) => `A diff shows ${lines} lines, file by file.`,
  storyTold: 'An explanation starts with the few that matter.',

  valueLead: 'The page takes one real value and follows it through the old code and the new code, so you can see where the two part.',
  quizLead: (count) => `One of the ${count} questions on that page.`,
  quizMore: 'Answer the rest on the full page',

  installLead: 'Two steps. After that, the next pull request you open gets a short comment that links to its page.',
  stepSecret: 'Save your AI key as a repository secret.',
  stepWorkflow: 'Add this file to your default branch as <code>.github/workflows/explain-pr.yml</code>.',
  provider: 'AI provider',
  copy: 'Copy',
  copied: 'Copied',
  copyFailed: 'Select the text to copy it',
  afterInstall: 'New commits mark the explanation as outdated. Anyone with write access can comment <code>/explain</code> to get a new one.',

  know: ({ low, high, runs }) => [
    ['Where the page lives', 'In the workflow run, as an artifact. Opening it needs read access to the repository. GitHub keeps it for 14 days unless you change that.'],
    ['What it costs', `Whatever your AI provider charges. ${runs} test runs with DeepSeek V4.1 Flash cost between ${low} and ${high} each.`],
    ['Where your code goes', 'The title, the description, the diff and up to six full files go to the AI provider you choose. Files whose names suggest secrets are left out. There is no PR Explainer server.'],
    ['How far to trust it', 'The Action drops references to lines that do not exist and copies the code from the repository. A second pass compares the text with the diff and answers the quiz without seeing the marked answers. The explanation can still be wrong.'],
    ['What it does not do', 'It is not a reviewer. It does not hunt for bugs, comment on lines or approve anything.'],
    ['Pull requests from forks', 'GitHub does not give them your AI key, so they do not start on their own. Someone with write access comments <code>/explain</code>. The Action reads the code through Git and never runs it.']
  ],

  footer: {
    source: 'Source code',
    video: 'Video of the first version',
    author: 'Rafael Torres',
    independent: 'An independent project, not affiliated with Geoffrey Litt.'
  }
};

const pt = {
  htmlLang: 'pt-BR',
  title: 'PR Explainer: entenda um pull request antes de aprovar',
  description: 'Uma GitHub Action que explica cada pull request em uma página, com o código real ao lado do texto e um quiz no final.',
  nav: { overview: 'Visão geral', page: 'Um exemplo', idea: 'A ideia', value: 'Código antigo e novo', quiz: 'O quiz', install: 'Instalar', know: 'Antes de usar' },
  otherLanguage: 'English',
  skipLink: 'Ir para o conteúdo',

  headline: 'Entenda um pull request antes de aprovar.',
  lead: 'PR Explainer é uma GitHub Action. Para cada pull request, ela escreve uma página que explica a mudança, mostra o código ao lado de cada ponto e termina com um quiz.',
  ctaInstall: 'Usar em um repositório',
  ctaRead: 'Ler uma página real',
  terms: `${link(REPO, 'Código aberto')}, MIT. Você usa a sua própria chave de IA.`,

  pageLead: ({ seconds, cost, corrected }) => `Esta explica o pull request #5 deste projeto. Foi escrita pelo DeepSeek V4.1 Flash em ${seconds} segundos, por ${cost}. Depois de conferir, corrigimos ${corrected} trechos à mão.`,
  corrected: (count) => `Este é o exemplo da página do projeto. ${count} trechos foram corrigidos à mão depois de uma conferência.`,
  pageOpen: 'Abrir a página inteira',
  pageFile: 'É um único arquivo HTML. Funciona offline e não faz nenhuma requisição de rede.',

  quote: 'Meu gargalo deixou de ser escrever código. Passou a ser entender.',
  quoteBy: `Rafael Torres, que fez este projeto, no ${link(POST, 'post que deu início a ele')}`,
  credit: `Geoffrey Litt deu nome ao problema em ${link(ESSAY, 'Understanding is the new bottleneck')}. A ordem da página vem da skill <code>explain-diff</code>, criada por ele: contexto, intuição, código, quiz.`,
  storyDiff: (lines) => `Um diff mostra ${lines} linhas, arquivo por arquivo.`,
  storyTold: 'Uma explicação começa pelas poucas que importam.',

  valueLead: 'A página pega um valor real e o acompanha pelo código antigo e pelo novo, para você ver onde os dois se separam.',
  quizLead: (count) => `Uma das ${count} perguntas daquela página.`,
  quizMore: 'Responder as outras na página inteira',

  installLead: 'São dois passos. Depois deles, o próximo pull request que você abrir recebe um comentário curto com o link da página.',
  stepSecret: 'Salve a sua chave de IA como secret do repositório.',
  stepWorkflow: 'Adicione este arquivo ao branch padrão como <code>.github/workflows/explain-pr.yml</code>.',
  provider: 'Provedor de IA',
  copy: 'Copiar',
  copied: 'Copiado',
  copyFailed: 'Selecione o texto para copiar',
  afterInstall: 'Commits novos deixam a explicação desatualizada. Quem tem acesso de escrita pode comentar <code>/explain</code> para gerar outra.',

  know: ({ low, high, runs }) => [
    ['Onde a página fica', 'Na execução do workflow, como artefato. Para abrir, é preciso ter acesso de leitura ao repositório. O GitHub guarda a página por 14 dias, e você pode mudar esse prazo.'],
    ['Quanto custa', `O que o seu provedor de IA cobrar. ${runs} execuções de teste com o DeepSeek V4.1 Flash custaram entre ${low} e ${high} cada.`],
    ['Para onde vai o seu código', 'O título, a descrição, o diff e até seis arquivos completos vão para o provedor de IA que você escolher. Arquivos com nome de segredo ficam de fora. Não existe um servidor do PR Explainer.'],
    ['Até onde confiar', 'A Action descarta referências a linhas que não existem e copia o código do repositório. Depois, uma segunda passada compara o texto com o diff e responde ao quiz sem ver o gabarito. A explicação ainda pode estar errada.'],
    ['O que ela não faz', 'Não é um revisor. Não procura bugs, não comenta linhas e não aprova nada.'],
    ['Pull requests de forks', 'O GitHub não entrega a sua chave de IA a eles, então não começam sozinhos. Quem tem acesso de escrita comenta <code>/explain</code>. A Action lê o código pelo Git e nunca o executa.']
  ],

  footer: {
    source: 'Código-fonte',
    video: 'Vídeo da primeira versão',
    author: 'Rafael Torres',
    independent: 'Projeto independente, sem vínculo com Geoffrey Litt.'
  }
};

module.exports = { REPO, VIDEO, copy: { en, 'pt-BR': pt } };
