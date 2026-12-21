import { CHARACTERS } from '@/engine/constants';
import { createGame } from '@/engine';
import type { Card, Character, Command, GameState, GameView } from '@/engine';

/**
 * Partida guiada: mãos, tokens e todas as jogadas do bot são combinadas,
 * mas cada comando passa pela engine real, então as regras são as de verdade.
 */

export const TUTOR = 'p1';
const ME = 'p0';

type Text = string | ((v: GameView) => string);

interface Base {
  title?: string;
  text?: Text;
  /** Valores de `data-tut-key` a destacar na tela. */
  focus?: string[];
}

export type TutorialStep =
  /** Explicação: o jogo para até o jogador clicar em "próximo". */
  | (Base & { kind: 'info'; final?: boolean })
  /** O jogador precisa enviar exatamente este comando. */
  | (Base & { kind: 'you'; cmd: Command; wrong: string })
  /** O mentor joga este comando sozinho. */
  | (Base & { kind: 'bot'; cmd: Command });

const card = (id: string, character: Character): Card => ({ id, character, promptUses: 0 });

export function createTutorialGame(name: string): GameState {
  const s = createGame({
    players: [
      { name: name || 'você', kind: 'human' },
      { name: 'mentor.bot', kind: 'bot', difficulty: 'easy' },
    ],
    iaMode: 'balanced',
    seed: 2026,
  });
  const [me, tutor] = s.players as [GameState['players'][0], GameState['players'][0]];
  me.tokens = 2;
  me.influences = [
    { card: card('k1', 'senior'), revealed: false },
    { card: card('k2', 'qa'), revealed: false },
  ];
  tutor.tokens = 4;
  tutor.influences = [
    { card: card('k3', 'hacker'), revealed: false },
    { card: card('k4', 'fullstack'), revealed: false },
  ];
  const rest: Character[] = ['devops', 'ia', 'senior', 'qa', 'fullstack', 'devops', 'hacker', 'senior', 'qa', 'devops', 'hacker', 'fullstack'];
  s.deck = rest.map((c, i) => card(`k${i + 5}`, c));
  return s;
}

const myLive = (v: GameView): Character | undefined => v.players.find((p) => p.id === ME)?.influences.find((i) => !i.revealed)?.character;

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    kind: 'info',
    title: 'Bem-vindo ao COUP: DEV EDITION',
    text: 'Esta é uma partida curta contra o mentor.bot. As cartas estão combinadas, mas as regras são as de verdade. Eu explico cada jogada.',
  },
  {
    kind: 'info',
    title: 'Suas cartas',
    text: 'Você tem DEV SÊNIOR e QA. Só você vê as suas cartas. Cada uma é uma influência: quem perde as duas está fora. O último que sobrar vence.',
    focus: ['hand'],
  },
  {
    kind: 'info',
    title: 'Tokens',
    text: 'Tokens são o dinheiro do jogo. Você tem 2 e o mentor tem 4. Eles pagam as ações mais fortes.',
    focus: ['my-tokens', 'seat-p1'],
  },
  {
    kind: 'you',
    title: 'Use uma habilidade',
    text: 'O DEV SÊNIOR faz Code Review: +3 tokens. Você tem a carta, então é uma jogada segura. Clique em Code Review.',
    focus: ['act-codeReview'],
    cmd: { type: 'ACTION', playerId: ME, action: 'codeReview' },
    wrong: 'Agora use o Code Review do seu DEV SÊNIOR.',
  },
  {
    kind: 'bot',
    title: 'Toda alegação pode ser desafiada',
    text: 'Ninguém vê as suas cartas, então o mentor decide se acredita que você tem DEV SÊNIOR...',
    cmd: { type: 'PASS', playerId: TUTOR },
  },
  {
    kind: 'info',
    title: '+3 tokens',
    text: 'Ele acreditou e você ficou com 5 tokens. Agora é a vez do mentor.',
    focus: ['my-tokens'],
  },
  {
    kind: 'bot',
    title: 'Vez do mentor',
    text: 'Observe o que ele vai fazer...',
    cmd: { type: 'ACTION', playerId: TUTOR, action: 'foreignAid' },
  },
  {
    kind: 'you',
    title: 'Bloqueie',
    text: 'O mentor pediu Ajuda Externa (+2). Quem tem DEV SÊNIOR pode bloquear com “Precisa de testes”. Você tem! Bloqueie.',
    focus: ['block-senior'],
    cmd: { type: 'BLOCK', playerId: ME, character: 'senior' },
    wrong: 'Bloqueie com o DEV SÊNIOR (“Precisa de testes”).',
  },
  {
    kind: 'bot',
    title: 'Bloquear também é alegar',
    text: 'O mentor pode desafiar o seu bloqueio, porque você disse ter DEV SÊNIOR...',
    cmd: { type: 'PASS', playerId: TUTOR },
  },
  {
    kind: 'info',
    title: 'Bloqueado',
    text: 'Ele não desafiou e a Ajuda Externa foi cancelada. Agora é a sua vez de novo.',
  },
  {
    kind: 'you',
    title: 'Hora de blefar',
    text: 'Derrubar servidor (DEVOPS) rouba 2 tokens de alguém. Você NÃO tem DEVOPS, mas pode alegar mesmo assim: isso é o blefe. Escolha Derrubar servidor e mire no mentor.',
    focus: ['act-takedown', 'target-p1'],
    cmd: { type: 'ACTION', playerId: ME, action: 'takedown', target: TUTOR },
    wrong: 'Escolha Derrubar servidor e mire no mentor.bot.',
  },
  {
    kind: 'bot',
    title: 'Será que ele acredita?',
    text: 'O mentor está pensando se você tem mesmo DEVOPS...',
    cmd: { type: 'CHALLENGE', playerId: TUTOR },
  },
  {
    kind: 'you',
    title: 'Pego no blefe!',
    text: 'Ele desafiou e você não tinha DEVOPS. Quem perde um desafio revela uma carta. Revele o DEV SÊNIOR e guarde a QA: ela vai ser útil já já.',
    focus: ['lose-senior'],
    cmd: { type: 'LOSE_INFLUENCE', playerId: ME, cardId: 'k1' },
    wrong: 'Revele o DEV SÊNIOR para ficar com a QA.',
  },
  {
    kind: 'info',
    title: 'Blefe tem risco',
    text: 'A carta revelada fica virada na mesa para todos verem. No painel ~/baralho dá para contar quais cartas já saíram, o que ajuda a perceber blefes.',
    focus: ['tracker'],
  },
  {
    kind: 'bot',
    title: 'Vez do mentor',
    text: 'Ele está escolhendo a jogada...',
    cmd: { type: 'ACTION', playerId: TUTOR, action: 'exploit', target: ME },
  },
  {
    kind: 'you',
    title: 'Exploit em você!',
    text: 'Exploit (HACKER) custa 3 e faz o alvo perder uma carta. Você pode duvidar que ele tem HACKER, mas, se ele tiver, você perde a sua última carta. Não arrisque: clique em Passar.',
    focus: ['pass'],
    cmd: { type: 'PASS', playerId: ME },
    wrong: 'Desta vez, passe o desafio. Você vai bloquear em seguida.',
  },
  {
    kind: 'you',
    title: 'A QA te salva',
    text: 'Agora vem a janela de bloqueio. A QA bloqueia Exploit com “Bug reportado”, e você tem QA. Bloqueie!',
    focus: ['block-qa'],
    cmd: { type: 'BLOCK', playerId: ME, character: 'qa' },
    wrong: 'Bloqueie com a QA (“Bug reportado”).',
  },
  {
    kind: 'bot',
    title: 'Ele vai duvidar?',
    text: 'O mentor está decidindo se acredita na sua QA...',
    cmd: { type: 'CHALLENGE', playerId: TUTOR },
  },
  {
    kind: 'bot',
    cmd: { type: 'LOSE_INFLUENCE', playerId: TUTOR, cardId: 'k3' },
  },
  {
    kind: 'info',
    title: 'Desafio vencido',
    text: (v) => {
      const c = myLive(v);
      const now = c ? ` Agora a sua carta é ${CHARACTERS[c].name}.` : '';
      return `Ele desafiou, mas você tinha a QA: quem perdeu uma carta foi ele (o HACKER). Ao provar a carta, você a devolve ao baralho e compra outra.${now} E os 3 tokens do Exploit ele não recupera.`;
    },
    focus: ['hand', 'seat-p1'],
  },
  {
    kind: 'you',
    title: 'Ações gerais',
    text: 'Ajuda Externa é uma ação geral: qualquer um pode usar, sem alegar carta. Dá +2, mas quem tem DEV SÊNIOR pode bloquear. Peça Ajuda Externa.',
    focus: ['act-foreignAid'],
    cmd: { type: 'ACTION', playerId: ME, action: 'foreignAid' },
    wrong: 'Use a Ajuda Externa.',
  },
  {
    kind: 'bot',
    title: 'Ele bloqueia?',
    text: 'O mentor poderia alegar DEV SÊNIOR para bloquear...',
    cmd: { type: 'PASS', playerId: TUTOR },
  },
  {
    kind: 'bot',
    title: 'Commit',
    text: 'Você tem 7 tokens. O mentor faz Commit: +1, a única ação que ninguém pode bloquear nem desafiar.',
    focus: ['my-tokens'],
    cmd: { type: 'ACTION', playerId: TUTOR, action: 'commit' },
  },
  {
    kind: 'you',
    title: 'Deploy na sexta',
    text: 'Com 7 tokens você pode fazer Deploy na sexta: o alvo perde uma carta, sem bloqueio e sem desafio. Com 10 ou mais tokens ele é obrigatório. Finalize o mentor!',
    focus: ['act-deploy', 'target-p1'],
    cmd: { type: 'ACTION', playerId: ME, action: 'deploy', target: TUTOR },
    wrong: 'Use o Deploy na sexta no mentor.bot.',
  },
  {
    kind: 'info',
    final: true,
    title: 'Build successful!',
    text: 'Você venceu o tutorial. Ainda falta conhecer o Refactor do FULL-STACK (trocar cartas com o baralho) e a IA, que imita qualquer personagem com o Prompt e bloqueia tudo com “Alucinação”. Veja tudo em regras.',
  },
];

/** Mesmo comando, ignorando campos opcionais ausentes. */
export function sameCommand(a: Command, b: Command): boolean {
  const pick = (c: Command) => {
    const o = c as Record<string, unknown>;
    return JSON.stringify([c.type, c.playerId, o.action ?? null, o.target ?? null, !!o.viaPrompt, o.character ?? null, o.cardId ?? null]);
  };
  return pick(a) === pick(b);
}

export function stepText(step: TutorialStep, view: GameView): string {
  return typeof step.text === 'function' ? step.text(view) : (step.text ?? '');
}
