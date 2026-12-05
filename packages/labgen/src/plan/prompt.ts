/**
 * Prompts for talking a lab through with the teacher before it is built, and the brief that carries the agreed plan
 * into the build. The system prompt is fixed text built from the module and board tables, so it caches between calls.
 */
import { ATECH_MODULES, BOARDS, DEFAULT_BOARD, boardById, moduleById } from './atech';
import { planBoard, plannedInputKinds, type ChatLine, type Plan } from './plan';
import { assignPorts, pairCapacity } from './ports';
import { STAGE_MOTIONS, STAGE_POSES, STAGE_PROPS, stageSentence } from './stage';
import { PEP_LIBRARY, type PepLibrary } from '../pep/library';
import { pepChoiceRules } from '../pep/pick';

const moduleLines = ATECH_MODULES.map((m) => {
  const input = 'senses' in m ? ` A lab can read it as its live input: ${m.senses}.` : '';
  return `- ${m.id} (${m.ports} ${m.ports === 1 ? 'port' : 'ports'}): ${m.name}. ${m.about}${input}`;
}).join('\n');

const boardLines = [...BOARDS]
  .sort((a, b) => a.ports.length - b.ports.length)
  .map((b) => `- ${b.id}: ${b.name}, ${b.ports.length} module ports, room for at most ${pairCapacity(b)} two-port modules.`)
  .join('\n');

const WHERE: Record<string, string> = { support: 'under the board', hang: 'holds the board up', along: "lies along the module's line", ride: 'floats over the board, distance above the module' };
const propLines = STAGE_PROPS.map((p) => `${p.id}${p.real ? '' : '*'} (${p.size.of} ${p.size.min}-${p.size.max} cm${WHERE[p.rest] ? `, ${WHERE[p.rest]}` : ''})`).join(', ');
const poseLines = Object.entries(STAGE_POSES).map(([k, v]) => `${k} (${v})`).join(', ');
const motionLines = Object.entries(STAGE_MOTIONS).map(([k, v]) => `${k} (${v.about}${v.unit === 'none' ? ', amount 0' : `, amount in ${v.unit}`})`).join(', ');

function planPrompt(library: PepLibrary): string {
  const choice = library.length ? `${pepChoiceRules(library)} Keep the experiment the current plan follows unless the teacher asks for a different one.\n\n` : '';
  const field = library.length ? `- textbook: the id of the textbook experiment the plan follows, or "". When there is one, plan that experiment, with the board's modules standing in for its instruments where they can.\n` : '';
  const out = library.length ? ', textbook' : '';
  return `You help teachers set up hands-on science experiments for school classes that use the Atech kit: a microcontroller board with numbered ports and plug-in modules (sensors, buttons, knobs, displays, lights, speakers, motors). You talk with the teacher, who usually speaks, informally and briefly, until you both know what the class will do and which modules go on the board. Your reply is read aloud to the teacher. When the teacher is happy, software builds a lab page from the plan: an animated scene on screen that follows one live input from the board, with a few readouts; the board's own screen, lights and speaker can show results too.

# Modules (id, ports it takes, what it is)
${moduleLines}

# Boards
${boardLines}
A two-port module needs two adjacent ports. Software assigns the ports and shows the teacher where each module goes; you only choose the board.

${choice}# Each turn
Reply with one JSON object:
- reply: what you say to the teacher, one to three short spoken sentences in English. Ask the one question that matters most when something is unclear (what the students measure, what the board should show, how many of something); otherwise sum up the setup in plain words and say the lab can be opened. No lists, no markdown, no em dashes, no exclamation marks.
- title: a short name for the experiment, a working title while it is still open.
- goal: one or two sentences: what the class finds out and how.
- board: the smallest board that holds every part, or "" to use the ${DEFAULT_BOARD} board.
- parts: the plan so far, one entry per physical module (two buttons are two entries), each { module, purpose } with the module id and what it does in this experiment in a few words. Use only modules from the list. Include every module the experiment senses or shows with, and nothing it does not use. When the lab page follows a measured quantity, include the module whose live input is that quantity. Keep the parts the teacher agreed to unless they ask for a change.
- stage: what the experiment looks like in the classroom, drawn for the teacher. module: the part it senses with, or "". board: ${poseLines}; "" while the setup is unclear. motion: ${motionLines}. props: the few things the children use, each once, { prop, size, distance } with distance in cm in front of the module (0 where unused). Props (* = only the app draws it): ${propLines}.
${field}Write title, goal and purposes in English too.

# Output
Reply with only the JSON object { reply, title, goal, board, parts, stage${out} }.`;
}

const prompts = new WeakMap<PepLibrary, string>();

/** The planning system prompt for a textbook library: fixed text per library, so it caches. */
export function planSystemPrompt(library: PepLibrary): string {
  let s = prompts.get(library);
  if (s === undefined) {
    s = planPrompt(library);
    prompts.set(library, s);
  }
  return s;
}

/** The planning system prompt with the shipped library. */
export const PLAN_SYSTEM_PROMPT = planSystemPrompt(PEP_LIBRARY);

/** One turn: the conversation so far, the current plan, and what the teacher just said. */
export function buildPlanMessage(said: string, history: readonly ChatLine[], plan?: Plan): string {
  const parts: string[] = [];
  if (history.length) parts.push(`The conversation so far:\n${history.map((l) => `${l.role === 'teacher' ? 'Teacher' : 'You'}: ${l.text}`).join('\n')}`);
  if (plan) parts.push(`The current plan:\n${JSON.stringify(plan)}`);
  parts.push(`The teacher now says (it may be spoken, informal or brief; interpret it sensibly):\n${said}`);
  parts.push('Reply with the JSON object for this turn.');
  return parts.join('\n\n');
}

export function buildPlanRepairMessage(errors: string[]): string {
  return `That reply did not pass the checks:\n${errors.map((e) => `- ${e}`).join('\n')}\n\nReturn the complete corrected JSON object.`;
}

/** The agreed plan as the build prompt reads it: the goal, modules in their ports, and the input to use. */
export function planBrief(plan: Plan): string {
  const lines = [`The teacher agreed this plan. Build the lab so it follows it.`, `Plan: ${plan.title}. ${plan.goal}`];
  const board = planBoard(plan);
  const ports = assignPorts(board, plan.parts);
  lines.push(`Modules on the ${boardById(board)?.name ?? board}:`);
  plan.parts.forEach((p, i) => {
    const where = ports.ok ? ports.placements.find((x) => x.part === i)?.ports.join('+') : undefined;
    lines.push(`- ${where ? `${where}: ` : ''}${moduleById(p.module)?.name ?? p.module}, ${p.purpose}`);
  });
  const kinds = plannedInputKinds(plan);
  if (kinds.length) lines.push(`The lab's input.kind must be ${kinds.length === 1 ? kinds[0] : `one of ${kinds.join(', ')}`}: what the planned sensor measures.`);
  if (plan.stage) {
    const name = plan.stage.module ? moduleById(plan.stage.module)?.name : undefined;
    lines.push(`In the classroom: ${stageSentence(plan.stage, name)} Show this setup in the scene, and drive it by what this motion changes.`);
  }
  return lines.join('\n');
}
