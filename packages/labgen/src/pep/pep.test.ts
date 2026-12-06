import { describe, expect, it } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { EXAMPLE_LABS, validateLabSpec, type LabSpec, type QualityReport } from '@together/labspec';
import shipped from '../../data/pep-experiments.json';
import { createLabgenState, handleCreateLab, type LabClient, type LabStream, type LabSuccessBody, type PlanSuccessBody } from '../handler';
import { LABGEN_SYSTEM_PROMPT, toWire } from '../prompt';
import { LABSPEC_OUTPUT_SCHEMA, TEXTBOOK_LABSPEC_OUTPUT_SCHEMA } from '../schema';
import { PLAN_OUTPUT_SCHEMA, planOutputSchema } from '../plan/plan';
import { PLAN_SYSTEM_PROMPT, planSystemPrompt } from '../plan/prompt';
import { checkTextbookCoverage, withTextbookCoverage } from '../quality';
import { priceOf } from '../cost';
import { checkPepLibrary, PEP_LIBRARY, pepBrief, pepIndex, pepSourceTitle, type PepEntry } from './library';
import { pickSystemPrompt } from './pick';

// ---------------------------------------------------------------------------------------------
// Fixture: paraphrased entries in the shape the extraction job writes. Test data only.
// ---------------------------------------------------------------------------------------------

const t = (zh: string, en: string) => ({ zh, en });

const RESISTANCE: PepEntry = {
  id: 'phy8b-resistance-and-motion',
  subject: 'physics',
  book: '物理 八年级下册',
  chapter: '第八章',
  section: '第1节',
  page: 17,
  title: t('探究阻力对物体运动的影响', 'How resistance affects the motion of an object'),
  topics: ['牛顿第一定律', '阻力', '惯性'],
  aim: t('研究水平面上的阻力对小车运动距离的影响。', 'Find out how resistance on a level surface changes how far a cart travels.'),
  principle: t('小车从斜面同一高度滑下，到达水平面时速度相同；水平面越光滑，阻力越小，小车运动得越远。', 'A cart released from the same height on a ramp reaches the level surface at the same speed; the smoother the surface, the less resistance and the farther it goes.'),
  equipment: [t('斜面', 'Ramp'), t('小车', 'Cart'), t('毛巾、棉布、木板', 'Towel, cotton cloth and a wooden board'), t('刻度尺', 'Ruler')],
  steps: [
    t('在水平面上铺毛巾，让小车从斜面顶端由静止滑下，测出小车在水平面上运动的距离。', 'Lay the towel on the level surface, release the cart from rest at the top of the ramp and measure how far it travels on the level.'),
    t('把毛巾换成棉布，让小车从同一高度滑下，测出运动距离。', 'Replace the towel with cotton cloth, release the cart from the same height and measure the distance.'),
    t('去掉棉布，让小车在木板上运动，测出运动距离。', 'Remove the cloth, let the cart run on the bare board and measure the distance.'),
    t('比较三次的距离，推理阻力为零时小车的运动情况。', 'Compare the three distances and reason what the cart would do with no resistance at all.'),
  ],
  variables: {
    independent: t('水平面的粗糙程度（阻力大小）', 'Roughness of the level surface (amount of resistance)'),
    dependent: t('小车在水平面上运动的距离', 'Distance the cart travels on the level surface'),
    controlled: [t('小车从斜面上滑下的高度', 'Height the cart is released from'), t('同一辆小车', 'The same cart')],
  },
  data_table: [t('表面材料', 'Surface'), t('阻力大小', 'Resistance'), t('小车运动的距离 s/m', 'Distance travelled s / m')],
  conclusion: t('阻力越小，小车运动的距离越远；如果不受阻力，小车将做匀速直线运动。', 'The less resistance, the farther the cart goes; with no resistance it would keep moving in a straight line at constant speed.'),
  cautions: [t('每次都让小车从斜面同一位置由静止释放。', 'Release the cart from rest at the same point on the ramp every time.')],
};

const OXYGEN: PepEntry = {
  id: 'chem9a-oxygen-preparation',
  subject: 'chemistry',
  book: '化学 九年级上册',
  chapter: '第二单元',
  section: '实验活动1',
  page: [44, 45],
  title: t('氧气的实验室制取与性质', 'Preparing oxygen in the laboratory and testing its properties'),
  topics: ['氧气', '实验室制取气体', '催化剂'],
  aim: t('学习实验室制取氧气的方法，认识氧气的性质。', 'Learn how oxygen is prepared in the laboratory and observe its properties.'),
  principle: t('加热高锰酸钾分解生成氧气；氧气不易溶于水，可用排水法收集；氧气能支持燃烧。', 'Heating potassium permanganate releases oxygen; oxygen dissolves poorly in water, so it is collected over water; oxygen supports burning.'),
  equipment: [t('试管、铁架台、酒精灯', 'Test tube, iron stand, spirit lamp'), t('集气瓶、水槽、导管', 'Gas jars, trough, delivery tube'), t('高锰酸钾、木条、木炭', 'Potassium permanganate, wooden splint, charcoal')],
  steps: [
    t('检查装置的气密性。', 'Check that the apparatus is airtight.'),
    t('在试管中装入少量高锰酸钾，管口放一团棉花，固定在铁架台上。', 'Put a little potassium permanganate in the test tube with cotton wool at its mouth and clamp it to the stand.'),
    t('加热试管，待气泡连续均匀冒出时开始收集。', 'Heat the tube and start collecting once bubbles come out steadily.'),
    t('收集满后，先把导管移出水面，再熄灭酒精灯。', 'When the jar is full, take the tube out of the water first, then put out the lamp.'),
    t('把带火星的木条伸入集气瓶中，观察现象。', 'Put a glowing splint into the jar and watch what happens.'),
  ],
  variables: { controlled: [] },
  data_table: [t('实验内容', 'What was done'), t('现象', 'Observation'), t('结论', 'Conclusion')],
  conclusion: t('氧气能使带火星的木条复燃，说明氧气能支持燃烧。', 'Oxygen relights a glowing splint: it supports burning.'),
  cautions: [t('试管口略向下倾斜。', 'Tilt the mouth of the tube slightly downward.'), t('先移导管后熄灯，防止水倒吸。', 'Take the tube out before putting out the lamp so water is not sucked back.')],
};

const BOILING: PepEntry = {
  id: 'phy8a-water-boiling',
  subject: 'physics',
  book: '物理 八年级上册',
  chapter: '第三章',
  section: '第3节',
  page: [59, 60],
  title: t('探究水沸腾时温度变化的特点', 'How the temperature of water changes as it boils'),
  topics: ['汽化', '沸腾', '沸点'],
  aim: t('观察水沸腾前后的现象和温度变化。', 'Watch water before and while it boils and how its temperature changes.'),
  principle: t('水沸腾时继续吸热，温度保持不变，这个温度叫做沸点。', 'Boiling water keeps taking in heat while its temperature stays the same: the boiling point.'),
  equipment: [t('烧杯、温度计', 'Beaker, thermometer'), t('酒精灯、铁架台、石棉网', 'Spirit lamp, iron stand, gauze'), t('秒表', 'Stopwatch')],
  steps: [
    t('组装装置，温度计的玻璃泡浸没在水中。', 'Set up the apparatus with the thermometer bulb under water.'),
    t('加热，水温到90 ℃后每隔1 min记录一次温度。', 'Heat; from 90 °C record the temperature every minute.'),
    t('观察沸腾前后气泡的变化。', 'Watch how the bubbles change before and during boiling.'),
    t('沸腾后继续加热几分钟并记录。', 'Keep heating a few minutes after it boils and keep recording.'),
    t('根据数据画出温度—时间图像。', 'Plot temperature against time from the data.'),
  ],
  variables: {
    independent: t('加热时间', 'Heating time'),
    dependent: t('水的温度', 'Temperature of the water'),
    controlled: [t('水的质量', 'Mass of water')],
  },
  data_table: [t('时间 t/min', 'Time t / min'), t('温度 T/℃', 'Temperature T / °C')],
  conclusion: t('水沸腾时继续吸热，温度不变。', 'While water boils it keeps absorbing heat and its temperature stays the same.'),
  cautions: [t('温度计不能碰到容器底和壁。', 'Keep the thermometer off the bottom and sides of the beaker.')],
};

const FRICTION: PepEntry = {
  id: 'phy8b-sliding-friction',
  subject: 'physics',
  book: '物理 八年级下册',
  chapter: '第八章',
  section: '第3节',
  page: [24, 26],
  title: t('研究影响滑动摩擦力大小的因素', 'What the size of sliding friction depends on'),
  topics: ['摩擦力', '二力平衡', '控制变量'],
  aim: t('探究滑动摩擦力的大小与压力、接触面粗糙程度的关系。', 'Find how sliding friction depends on the pressing force and on how rough the surfaces are.'),
  principle: t('用弹簧测力计水平匀速拉动木块，拉力与滑动摩擦力是一对平衡力。', 'Pulling the block level at constant speed with a spring balance, the pull balances the sliding friction.'),
  equipment: [t('长木板、木块', 'Long board, wooden block'), t('弹簧测力计', 'Spring balance'), t('砝码', 'Weights'), t('毛巾、棉布', 'Towel, cotton cloth')],
  steps: [
    t('用弹簧测力计水平匀速拉动木板上的木块，读出拉力。', 'Pull the block on the board level at constant speed and read the spring balance.'),
    t('在木块上加砝码，重复实验。', 'Add weights on the block and repeat.'),
    t('在木板上铺毛巾，重复实验。', 'Lay the towel on the board and repeat.'),
    t('比较数据，得出结论。', 'Compare the readings and draw a conclusion.'),
  ],
  variables: {
    independent: t('压力大小；接触面粗糙程度', 'Pressing force; roughness of the surfaces'),
    dependent: t('滑动摩擦力的大小', 'Size of the sliding friction'),
    controlled: [t('拉动速度', 'Pulling speed')],
  },
  data_table: [t('实验次数', 'Run'), t('接触面', 'Surface'), t('压力情况', 'Load'), t('弹簧测力计示数 F/N', 'Spring balance reading F / N')],
  conclusion: t('压力越大、接触面越粗糙，滑动摩擦力越大。', 'The harder the surfaces press together and the rougher they are, the larger the sliding friction.'),
  cautions: [t('拉动时保持弹簧测力计水平。', 'Keep the spring balance level while pulling.')],
};

const BASES = [RESISTANCE, OXYGEN, BOILING, FRICTION];
const LIBRARY: PepEntry[] = [...BASES];
/** 40 typical entries: the four above, then copies of them under their own ids. */
const LIBRARY_40: PepEntry[] = Array.from({ length: 40 }, (_, i) => (i < BASES.length ? BASES[i]! : { ...BASES[i % BASES.length]!, id: `${BASES[i % BASES.length]!.id}-${i}` }));

// ---------------------------------------------------------------------------------------------
// A fake streaming client (as in labgen.test.ts).
// ---------------------------------------------------------------------------------------------

type Reply = { text: string; stop?: string } | Error;

function fakeClient(replies: Reply[]) {
  const calls: Record<string, unknown>[] = [];
  const client: LabClient = {
    beta: {
      messages: {
        stream(params) {
          calls.push(params as unknown as Record<string, unknown>);
          const reply = replies.shift() ?? new Error('no more replies');
          const s: LabStream = {
            on: () => s,
            async finalMessage() {
              if (reply instanceof Error) throw reply;
              return {
                id: 'msg',
                type: 'message',
                role: 'assistant',
                model: 'claude-opus-5-5',
                content: [{ type: 'text', text: reply.text, citations: null }],
                stop_reason: reply.stop ?? 'end_turn',
                stop_sequence: null,
                usage: { input_tokens: 1, output_tokens: 1 },
              } as unknown as Anthropic.Beta.Messages.BetaMessage;
            },
            abort() {},
          };
          return s;
        },
      },
    },
  };
  return { client, calls };
}

const ENV = { ANTHROPIC_API_KEY: 'sk-test-secret' };
const ctx = (client: LabClient, extra: Record<string, unknown> = {}) => ({ client, state: createLabgenState(ENV), ip: '1.2.3.4', quality: null, pep: LIBRARY, ...extra });
const userText = (call: Record<string, unknown>) => (call.messages as { content: string }[])[0]!.content;
const systemText = (call: Record<string, unknown>) => (call.system as { text: string }[])[0]!.text;
const schemaOf = (call: Record<string, unknown>) => (call.output_config as { format?: { schema: unknown } }).format?.schema;

const pendulum = EXAMPLE_LABS[0]!;
/** The example lab with a textbook section that covers RESISTANCE: input stands for the surface, period for the distance. */
const grounded = (over: Partial<LabSpec['textbook']> = {}): LabSpec => ({
  ...pendulum,
  textbook: {
    id: RESISTANCE.id,
    steps: [
      { text: 'Plug the distance sensor into port 1.', step: 0 },
      { text: 'Hold your hand far away: the towel.', step: 1 },
      { text: 'Move closer: the cloth.', step: 2 },
      { text: 'Closest: the bare board.', step: 3 },
      { text: 'Compare the three distances.', step: 4 },
    ],
    independent: 'input',
    dependent: 'period',
    adapted: 'The distance sensor stands in for changing the surface.',
    ...over,
  },
});
const pick = (id: string) => JSON.stringify({ textbook: id });

// ---------------------------------------------------------------------------------------------

describe('PEP library file', () => {
  it('ships empty, and an empty library leaves the prompts and schemas as they were', () => {
    expect(shipped).toEqual([]);
    expect(PEP_LIBRARY).toEqual([]);
    expect(planSystemPrompt([])).toBe(PLAN_SYSTEM_PROMPT);
    expect(PLAN_SYSTEM_PROMPT).not.toMatch(/textbook|人教版/);
    expect(planOutputSchema([])).toBe(PLAN_OUTPUT_SCHEMA);
    expect(Object.keys((PLAN_OUTPUT_SCHEMA as { properties: object }).properties)).not.toContain('textbook');
  });

  it('accepts well-formed entries and rejects duplicates, missing fields and empty steps', () => {
    expect(checkPepLibrary(LIBRARY_40)).toMatchObject({ ok: true });
    expect(checkPepLibrary([RESISTANCE, RESISTANCE])).toMatchObject({ ok: false, errors: [expect.stringMatching(/^1\.id: .*used twice/)] });
    const { aim: _aim, ...noAim } = RESISTANCE;
    expect(checkPepLibrary([noAim])).toMatchObject({ ok: false, errors: [expect.stringMatching(/^0\.aim/)] });
    expect(checkPepLibrary([{ ...RESISTANCE, steps: [] }])).toMatchObject({ ok: false, errors: [expect.stringMatching(/^0\.steps/)] });
    expect(checkPepLibrary([{ ...RESISTANCE, subject: 'biology' }])).toMatchObject({ ok: false });
    expect(checkPepLibrary([{ ...RESISTANCE, id: 'Not A Slug' }])).toMatchObject({ ok: false });
    expect(checkPepLibrary([{ ...RESISTANCE, page: [20, 17] }])).toMatchObject({ ok: false });
    expect(checkPepLibrary([{ ...RESISTANCE, title: { zh: '只有中文' } }])).toMatchObject({ ok: false });
    expect(checkPepLibrary({})).toMatchObject({ ok: false });
  });

  it('writes the source line and the index from the entry', () => {
    expect(pepSourceTitle(RESISTANCE)).toBe('人教版 物理 八年级下册, 第八章 第1节, p. 17: 探究阻力对物体运动的影响 (How resistance affects the motion of an object)');
    expect(pepSourceTitle(OXYGEN)).toContain('第二单元 实验活动1, pp. 44-45: 氧气的实验室制取与性质');
    expect(pepIndex(LIBRARY).split('\n')[0]).toBe('- phy8b-resistance-and-motion | physics | 物理 八年级下册 | 探究阻力对物体运动的影响 / How resistance affects the motion of an object | 牛顿第一定律、阻力、惯性');
  });
});

describe('plan mode chooses the textbook experiment', () => {
  const turn = { reply: 'We roll a cart over three surfaces. Ready to open the lab?', title: 'Resistance and motion', goal: 'Students see a cart roll farther on smoother surfaces.', board: '', parts: [{ module: 'icm40608', purpose: 'Measures the tilt' }] };

  it('puts the index in the cached system prompt and the ids in the schema, and keeps a known id', async () => {
    const { client, calls } = fakeClient([{ text: JSON.stringify({ ...turn, textbook: RESISTANCE.id }) }]);
    const r = await handleCreateLab({ prompt: "Newton's first law", mode: 'plan' }, ENV, ctx(client));
    expect(r.status).toBe(200);
    expect((r.body as PlanSuccessBody).plan.textbook).toBe(RESISTANCE.id);
    expect(calls[0]!.system).toEqual([{ type: 'text', text: planSystemPrompt(LIBRARY), cache_control: { type: 'ephemeral' } }]);
    expect(systemText(calls[0]!)).toContain(pepIndex(LIBRARY));
    expect(userText(calls[0]!)).not.toContain(RESISTANCE.id);
    expect((schemaOf(calls[0]!) as { properties: { textbook: { enum: string[] } } }).properties.textbook.enum).toEqual(['', ...LIBRARY.map((e) => e.id)]);
  });

  it('drops an id the library does not have, and "" means none', async () => {
    let f = fakeClient([{ text: JSON.stringify({ ...turn, textbook: 'phy9-made-up' }) }]);
    let r = await handleCreateLab({ prompt: "Newton's first law", mode: 'plan' }, ENV, ctx(f.client));
    expect(r.status).toBe(200);
    expect((r.body as PlanSuccessBody).plan).not.toHaveProperty('textbook');
    f = fakeClient([{ text: JSON.stringify({ ...turn, textbook: '' }) }]);
    r = await handleCreateLab({ prompt: 'a sound meter', mode: 'plan' }, ENV, ctx(f.client));
    expect((r.body as PlanSuccessBody).plan).not.toHaveProperty('textbook');
  });
});

describe('building from a textbook experiment', () => {
  const labReply = (textbook?: Record<string, unknown>) => JSON.stringify({ ...toWire(pendulum), ...(textbook ? { textbook } : {}) });
  const tb = { id: 'whatever-the-model-wrote', steps: [{ text: 'Do it.', step: 1 }], independent: 'input', dependent: 'period', adapted: '' };

  it('without a plan: one pick call over the index, then the build with the whole entry; the textbook is the first source', async () => {
    const { client, calls } = fakeClient([{ text: pick(RESISTANCE.id) }, { text: labReply(tb) }]);
    const r = await handleCreateLab({ prompt: "Newton's first law" }, ENV, ctx(client));
    expect(r.status).toBe(200);
    const body = r.body as LabSuccessBody;
    expect(calls).toHaveLength(2);
    expect(systemText(calls[0]!)).toBe(pickSystemPrompt(LIBRARY));
    expect(userText(calls[0]!)).toContain("Newton's first law");
    expect((schemaOf(calls[0]!) as { properties: { textbook: { enum: string[] } } }).properties.textbook.enum).toEqual(['', ...LIBRARY.map((e) => e.id)]);
    // The build: the same fixed system prompt as always, the entry in the user message, the schema with the textbook section.
    expect(systemText(calls[1]!)).toBe(LABGEN_SYSTEM_PROMPT);
    expect(userText(calls[1]!)).toContain(pepBrief(RESISTANCE));
    for (const s of RESISTANCE.steps) expect(userText(calls[1]!)).toContain(s.zh);
    expect(schemaOf(calls[1]!)).toBe(TEXTBOOK_LABSPEC_OUTPUT_SCHEMA);
    expect(body.sources[0]).toEqual({ title: pepSourceTitle(RESISTANCE), url: '' });
    // The server owns the textbook id.
    expect(body.spec.textbook).toMatchObject({ id: RESISTANCE.id, independent: 'input', dependent: 'period' });
  });

  it('a pick of "", an unknown id or a failed pick builds as before, with no textbook source', async () => {
    for (const first of [{ text: pick('') }, { text: '{"textbook":"phy9-made-up"}' }, new Anthropic.APIConnectionError({ message: 'down' })] as Reply[]) {
      const { client, calls } = fakeClient([first, { text: labReply(tb) }]);
      const r = await handleCreateLab({ prompt: 'a pendulum' }, ENV, ctx(client));
      expect(r.status).toBe(200);
      expect(calls).toHaveLength(2);
      expect(schemaOf(calls[1]!)).toBe(LABSPEC_OUTPUT_SCHEMA);
      expect(userText(calls[1]!)).not.toContain('PEP');
      expect((r.body as LabSuccessBody).sources).toEqual([]);
      expect((r.body as LabSuccessBody).spec).not.toHaveProperty('textbook');
    }
  });

  it('with an empty library there is no pick call', async () => {
    const { client, calls } = fakeClient([{ text: labReply() }]);
    const r = await handleCreateLab({ prompt: 'a pendulum' }, ENV, ctx(client, { pep: [] }));
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(schemaOf(calls[0]!)).toBe(LABSPEC_OUTPUT_SCHEMA);
  });

  it('with a plan: the plan carries the choice, so there is no pick call; an unknown id is none', async () => {
    const plan = { title: 'Resistance and motion', goal: 'Cart on three surfaces.', parts: [{ module: 'distance_sensor', purpose: 'Hand distance' }] };
    let f = fakeClient([{ text: labReply(tb) }]);
    let r = await handleCreateLab({ prompt: 'build it', plan: { ...plan, textbook: RESISTANCE.id } }, ENV, ctx(f.client));
    expect(r.status).toBe(200);
    expect(f.calls).toHaveLength(1);
    expect(userText(f.calls[0]!)).toContain(pepBrief(RESISTANCE));
    expect((r.body as LabSuccessBody).sources[0]!.title).toBe(pepSourceTitle(RESISTANCE));
    f = fakeClient([{ text: labReply() }]);
    r = await handleCreateLab({ prompt: 'build it', plan: { ...plan, textbook: 'phy9-made-up' } }, ENV, ctx(f.client));
    expect(r.status).toBe(200);
    expect(f.calls).toHaveLength(1);
    expect(userText(f.calls[0]!)).not.toContain('PEP');
    expect((r.body as LabSuccessBody).sources).toEqual([]);
  });

  it('runs the quality repair when the lab leaves out textbook steps, and keeps the lab that covers them', async () => {
    const perfect = (): QualityReport => ({ score: 100, checks: [{ id: 'finite', label: 'No broken math', passed: true }], issues: [], samples: 1 });
    const full = toWire(grounded()).textbook as Record<string, unknown>;
    const patch = JSON.stringify({ ops: [{ op: 'replace', path: '/textbook', value: full }] });
    const { client, calls } = fakeClient([{ text: pick(RESISTANCE.id) }, { text: labReply(tb) }, { text: patch }]);
    const r = await handleCreateLab({ prompt: "Newton's first law" }, ENV, ctx(client, { quality: perfect }));
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(3);
    const repair = userText(calls[2]!);
    expect(repair).toContain('textbook step 2');
    expect(repair).toContain('textbook step 4');
    const body = r.body as LabSuccessBody;
    expect(body.spec.textbook!.steps.map((s) => s.step)).toEqual([0, 1, 2, 3, 4]);
    expect(body.quality!.checks.find((c) => c.id === 'textbook')).toMatchObject({ passed: true });
    expect(body.quality!.score).toBe(100);
  });
});

describe('textbook coverage check', () => {
  it('passes a lab that covers every step in order and maps both variables', () => {
    const c = checkTextbookCoverage(grounded(), RESISTANCE);
    expect(c.issues).toEqual([]);
    expect(c.met).toBe(1);
  });

  it('names each missing step, a wrong order and a step number past the end', () => {
    const steps = [
      { text: 'a', step: 1 },
      { text: 'b', step: 3 },
      { text: 'c', step: 2 },
      { text: 'd', step: 9 },
    ];
    const c = checkTextbookCoverage(grounded({ steps }), RESISTANCE);
    expect(c.issues.map((i) => i.code)).toEqual(['textbook-step', 'textbook-order', 'textbook-step']);
    expect(c.issues[0]!.message).toContain(`textbook step 4: ${RESISTANCE.steps[3]!.en}`);
    expect(c.issues[1]!.path).toBe('/textbook/steps/2');
    expect(c.issues[2]!.path).toBe('/textbook/steps/3');
    expect(c.met).toBeCloseTo(5 / 6);
  });

  it('checks the variables against the lab: independent is input, t or a control; dependent follows it and is shown', () => {
    expect(checkTextbookCoverage(grounded({ independent: 'nope' }), RESISTANCE).issues.map((i) => i.code)).toEqual(['textbook-independent']);
    expect(checkTextbookCoverage(grounded({ independent: 'g' }), RESISTANCE).issues).toEqual([]);
    // theta follows the input but no readout shows it; rodPx is shown by no readout either.
    expect(checkTextbookCoverage(grounded({ dependent: 'theta' }), RESISTANCE).issues[0]!.message).toContain('no readout shows theta');
    // L does not change with the control amplitude.
    expect(checkTextbookCoverage(grounded({ independent: 'amplitude', dependent: 'L' }), RESISTANCE).issues[0]!.message).toContain('L does not change with amplitude');
    expect(checkTextbookCoverage(grounded({ dependent: 'missing' }), RESISTANCE).issues[0]!.code).toBe('textbook-dependent');
  });

  it('skips the variables a qualitative experiment does not have, and asks for the section when it is missing', () => {
    const c = checkTextbookCoverage(grounded({ id: OXYGEN.id, independent: '', dependent: '', steps: OXYGEN.steps.map((s, i) => ({ text: s.en, step: i + 1 })) }), OXYGEN);
    expect(c.issues).toEqual([]);
    const { textbook: _tb, ...bare } = grounded();
    expect(checkTextbookCoverage(bare, RESISTANCE)).toMatchObject({ met: 0, issues: [{ code: 'textbook', severity: 'error' }] });
  });

  it('warns when a sensor lab does not say which instrument it stands in for', () => {
    expect(checkTextbookCoverage(grounded({ adapted: '' }), RESISTANCE).issues).toMatchObject([{ code: 'textbook-adapted', severity: 'warning' }]);
  });

  it('adds the check to the report as one more check, with partial credit', () => {
    const report: QualityReport = { score: 100, checks: Array.from({ length: 3 }, (_, i) => ({ id: `c${i}`, label: 'x', passed: true })), issues: [], samples: 1 };
    const half = withTextbookCoverage(report, { issues: [{ code: 'textbook-step', severity: 'error', path: '/textbook/steps', message: 'm' }], met: 0.5 });
    expect(half.score).toBe(Math.round((100 * 3 + 50) / 4));
    expect(half.checks.at(-1)).toEqual({ id: 'textbook', label: 'Follows the textbook', passed: false });
    expect(half.issues[0]!.code).toBe('textbook-step');
  });
});

describe('LabSpec textbook section', () => {
  it('is kept and cleaned by the validator', () => {
    const r = validateLabSpec({ ...pendulum, textbook: { id: RESISTANCE.id, steps: [{ text: ' Do it. ', step: 1 }, { text: '', step: 2 }, { text: 'Own step', step: -3 }], independent: 'input', dependent: 'not an id', adapted: 'x' } });
    expect(r.ok && r.spec.textbook).toEqual({ id: RESISTANCE.id, steps: [{ text: 'Do it.', step: 1 }, { text: 'Own step', step: 0 }], independent: 'input', dependent: '', adapted: 'x' });
    const none = validateLabSpec({ ...pendulum, textbook: { steps: [] } });
    expect(none.ok && none.spec).not.toHaveProperty('textbook');
  });
});

describe('what grounding adds to the calls (40 typical entries)', () => {
  // Estimates from cost.ts's prices. Tokens are estimated two ways: cost.ts's CHARS_PER_TOKEN_LOW (2 characters a token)
  // and one token per CJK character plus one per 4 other characters (CJK text runs near a token a character).
  const cjk = (s: string) => (s.match(/[　-鿿＀-￯]/g) ?? []).length;
  const tokens = (s: string) => ({ chars: s.length, low: Math.ceil(s.length / 2), cjk: cjk(s) + Math.ceil((s.length - cjk(s)) / 4) });
  const usd = (n: number, factor = 1) => n * priceOf('claude-opus-5-5', false).input * factor;

  it('measures the index in the planning prompt, the pick call and the entry in the build message', () => {
    const before = PLAN_SYSTEM_PROMPT;
    const after = planSystemPrompt(LIBRARY_40);
    const planAdded = after.length - before.length;
    const addedCjk = cjk(after) - cjk(before);
    const plan = { cjk: addedCjk + Math.ceil((planAdded - addedCjk) / 4) };
    const pickSys = tokens(pickSystemPrompt(LIBRARY_40));
    const briefs = LIBRARY_40.slice(0, BASES.length).map((e) => tokens(pepBrief(e)));
    const out = {
      planIndexChars: planAdded,
      planIndexTokens: { low: Math.ceil(planAdded / 2), cjk: plan.cjk },
      pickSystemTokens: pickSys,
      briefTokens: briefs,
      usd: {
        planIndexCacheRead: usd(plan.cjk, 0.1),
        planIndexCacheWrite: usd(plan.cjk, 1.25),
        pickUncached: usd(pickSys.cjk),
        pickCacheRead: usd(pickSys.cjk, 0.1),
        briefMax: usd(Math.max(...briefs.map((b) => b.cjk))),
      },
    };
    if (process.env.PEP_COST) console.log(JSON.stringify(out, null, 1));
    expect(LIBRARY_40).toHaveLength(40);
    expect(planAdded).toBeGreaterThan(0);
    expect(pickSys.chars).toBeGreaterThan(planAdded / 2);
  });
});
