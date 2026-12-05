/**
 * Prompts for planning a lab before it is built, and the brief that carries an approved plan into the build. The
 * system prompt is fixed text built from the module and board tables, so it caches between calls.
 */
import { ATECH_MODULES, BOARDS, DEFAULT_BOARD, boardById, moduleById } from './atech';
import { NODE_KINDS, PLAN_LIMITS, planBoard, plannedInputKinds, type Plan } from './plan';
import { assignPorts, pairCapacity } from './ports';

const moduleLines = ATECH_MODULES.map((m) => {
  const input = 'senses' in m ? ` A lab can read it as its live input: ${m.senses}.` : '';
  return `- ${m.id} (${m.ports} ${m.ports === 1 ? 'port' : 'ports'}): ${m.name}. ${m.about}${input}`;
}).join('\n');

const boardLines = [...BOARDS]
  .sort((a, b) => a.ports.length - b.ports.length)
  .map((b) => `- ${b.id}: ${b.name}, ${b.ports.length} module ports, room for at most ${pairCapacity(b)} two-port modules.`)
  .join('\n');

export const PLAN_SYSTEM_PROMPT = `You plan hands-on science experiments for school classes that use the Atech kit: a microcontroller board with numbered ports and plug-in modules (sensors, buttons, knobs, displays, lights, speakers, motors). A teacher describes an experiment, often spoken, informal and brief. You analyse it and reply with a plan the teacher checks before anything is built. After the teacher approves it, software builds a lab page from the plan: an animated scene on screen that follows one live input from the board, with a few readouts; the board's own displays, lights and speaker can show results too.

# Modules (id, ports it takes, what it is)
${moduleLines}

# Boards
${boardLines}
A two-port module needs two adjacent ports. Software assigns the ports; you only choose the board.

# Plan
- title: a short name for the experiment.
- goal: one or two sentences: what the class finds out and how.
- board: the smallest board that holds every part, or "" to use the ${DEFAULT_BOARD} board.
- flow: a flowchart of the lesson as the class lives it. nodes (at most ${PLAN_LIMITS.nodes}) in the order the class meets them, each { id, text, kind }. id is short (n1, n2, ...). text is at most ${PLAN_LIMITS.nodeText} characters of plain classroom language. kind is one of ${NODE_KINDS.join(', ')}: start (exactly one, the first node), do (what the students do), sense (what a module measures), show (what the page or the board shows: screen, lights, sound), decide (a question whose answer picks the next step), end.
- edges: { from, to, label } between node ids. label is "" except on the branches of a decide node, which has at least two outgoing edges labelled with the answers. A loop back to an earlier step is allowed, for example to repeat a measurement.
- parts: one entry per physical module (two buttons are two entries), each { module, purpose } with the module id and what it does in this experiment in a few words. Use only modules from the list. Include every module the flowchart senses or shows with, and nothing it does not use. When the lab page follows a measured quantity, include the module whose live input is that quantity.

# Revising
When the message gives the current plan and the teacher's feedback, return the whole revised plan: change what the feedback asks for and what it implies, and keep the rest.

# Style
Plain sentences, no em dashes, no exclamation marks. Write the title, goal, node text, edge labels and purposes in the language the teacher used.

# Output
Reply with only the JSON object { title, goal, board, flow: { nodes, edges }, parts }.`;

export function buildPlanMessage(prompt: string): string {
  return `The teacher's request (it may be spoken, informal or brief; interpret it sensibly):\n${prompt}\n\nReply with the plan.`;
}

export function buildRevisePlanMessage(feedback: string, plan: Plan): string {
  return `Here is the current plan:\n${JSON.stringify(plan)}\n\nThe teacher's feedback (it may be spoken, informal or brief; interpret it sensibly):\n${feedback}\n\nReply with the whole revised plan.`;
}

export function buildPlanRepairMessage(errors: string[]): string {
  return `That plan did not pass the checks:\n${errors.map((e) => `- ${e}`).join('\n')}\n\nReturn the complete corrected plan as one JSON object.`;
}

/** The approved plan as the build prompt reads it: steps, modules in their ports, and the input to use. */
export function planBrief(plan: Plan): string {
  const lines = [`The teacher approved this plan. Build the lab so it follows it.`, `Plan: ${plan.title}. ${plan.goal}`, 'Steps:'];
  for (const n of plan.flow.nodes) {
    const out = plan.flow.edges.filter((e) => e.from === n.id).map((e) => (e.label ? `${e.to} (${e.label})` : e.to));
    lines.push(`- ${n.id} [${n.kind}] ${n.text}${out.length ? ` -> ${out.join(', ')}` : ''}`);
  }
  const board = planBoard(plan);
  const ports = assignPorts(board, plan.parts);
  lines.push(`Modules on the ${boardById(board)?.name ?? board}:`);
  plan.parts.forEach((p, i) => {
    const where = ports.ok ? ports.placements.find((x) => x.part === i)?.ports.join('+') : undefined;
    lines.push(`- ${where ? `${where}: ` : ''}${moduleById(p.module)?.name ?? p.module}, ${p.purpose}`);
  });
  const kinds = plannedInputKinds(plan);
  if (kinds.length) lines.push(`The lab's input.kind must be ${kinds.length === 1 ? kinds[0] : `one of ${kinds.join(', ')}`}: what the planned sensor measures.`);
  lines.push('Show in the scene and readouts what the sense and show steps describe.');
  return lines.join('\n');
}
