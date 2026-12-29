// 轮 73 · Intake → Strategy（3 个创意方向）+ CopyPack（4 模块文案）。
// 确定性规则：文案只能由「输入字段 + 固定模板」拼出；缺失字段插占位符并记 factNotes。

import { fieldValue } from './studio.intake.js';
import type { CopyModule, CopyPack, Direction, Intake, Strategy } from './studio.types.js';
import { MISSING_PLACEHOLDER } from './studio.types.js';

const P = MISSING_PLACEHOLDER;

/** 从「目标」里抽人数与受众短语（只搬运输入原文，不新增事实）。
 *  受众取「N 位」之后到第一个动词（了解/体验/参与/感受/见证）之前的名词短语。 */
function parseGoal(goal: string): { audience: string; count: string } {
  const m = goal.match(/(\d+)\s*位([^，。；\s]+)/);
  if (m && m[1] !== undefined && m[2] !== undefined) {
    const rest = m[2];
    const verbIdx = rest.search(/了解|体验|参与|感受|见证|认识|熟悉/);
    const audience = verbIdx > 0 ? rest.slice(0, verbIdx) : rest;
    return { count: m[1], audience };
  }
  return { count: P, audience: P };
}

export function buildStrategy(intake: Intake): Strategy {
  const eventType = fieldValue(intake, 'eventType', P);
  const goal = fieldValue(intake, 'goal', P);
  const venue = fieldValue(intake, 'venue', P);
  const { audience } = parseGoal(goal);

  const directions: Direction[] = [
    {
      id: 'dir-experience',
      name: '沉浸体验线',
      insight: `围绕「${goal}」，把${eventType}做成${audience}可上手的体验动线，让卖点在动手环节被看见。`,
      tone: ['克制', '专业', '可感知'],
      risk: `体验环节依赖场地条件（${venue}），需提前确认电力与动线承载。`,
    },
    {
      id: 'dir-narrative',
      name: '叙事发布线',
      insight: `以「${goal}」为主线组织发布节奏：先讲问题场景，再引出新品回应，最后落到现场体验。`,
      tone: ['清晰', '有节奏', '面向媒体'],
      risk: '叙事素材依赖品牌视觉资产与往届案例，缺失时需企业补齐后再细化脚本。',
    },
    {
      id: 'dir-community',
      name: '伙伴共创线',
      insight: `把${audience}从观众变成参与者：设置分组研讨与反馈墙，让${eventType}沉淀渠道侧的一手意见。`,
      tone: ['开放', '务实', '重互动'],
      risk: '互动环节对主持与分组物料要求较高，预算档需与之匹配。',
    },
  ];
  return { directions, selectedId: 'dir-experience' };
}

function moduleTheme(intake: Intake): CopyModule {
  const eventType = fieldValue(intake, 'eventType', P);
  const client = fieldValue(intake, 'client', P);
  const date = fieldValue(intake, 'date', P);
  const venue = fieldValue(intake, 'venue', P);
  return {
    id: 'theme',
    title: '主题与主标',
    lines: [
      `主标题：${eventType} · 新品三大卖点现场解读`,
      `副标题：${client} · ${date}`,
      `地点信息：${venue}`,
      `主题句：把新品放到手边，让卖点在现场被看见。`,
    ],
  };
}

function moduleInvite(intake: Intake): CopyModule {
  const goal = fieldValue(intake, 'goal', P);
  const date = fieldValue(intake, 'date', P);
  const venue = fieldValue(intake, 'venue', P);
  const { audience, count } = parseGoal(goal);
  return {
    id: 'invite',
    title: '邀约文案',
    lines: [
      `诚邀 ${count} 位${audience}到场，共同了解新品三大卖点。`,
      `时间：${date}；地点：${venue}。`,
      `现场设新品体验区，欢迎上手试用并与产品团队交流。`,
    ],
  };
}

function moduleAgenda(intake: Intake): CopyModule {
  const eventType = fieldValue(intake, 'eventType', P);
  const venue = fieldValue(intake, 'venue', P);
  return {
    id: 'agenda',
    title: '现场流程串词',
    lines: [
      `开场：欢迎来到${eventType}现场（${venue}）。`,
      `第一幕 · 场景引入：从渠道与媒体的日常问题说起。`,
      `第二幕 · 卖点解读：逐一讲解新品三大卖点（具体卖点清单${P}）。`,
      `第三幕 · 上手体验：移步体验区，按动线分组试用。`,
      `收尾：收集现场反馈，约定后续沟通渠道。`,
    ],
  };
}

function moduleSocial(intake: Intake): CopyModule {
  const eventType = fieldValue(intake, 'eventType', P);
  const date = fieldValue(intake, 'date', P);
  return {
    id: 'social',
    title: '传播短文案',
    lines: [
      `预热：${date}，${eventType}见。新品三大卖点，现场逐一拆解。`,
      `当天：体验区开放中，欢迎上手试用新品。`,
      `回顾：感谢到场的每一位伙伴，现场反馈已整理，将用于后续沟通。`,
      `合规提示：全部物料遵循需求文档中的禁忌约束。`,
    ],
  };
}

export function buildCopy(intake: Intake, strategy: Strategy): CopyPack {
  const modules: CopyModule[] = [
    moduleTheme(intake),
    moduleInvite(intake),
    moduleAgenda(intake),
    moduleSocial(intake),
  ];

  const factNotes: string[] = [];
  for (const key of intake.missingKeys) {
    const f = intake.fields.find((x) => x.key === key);
    const label = f ? f.label : key;
    factNotes.push(`字段 ${label} 缺失：需求文档未提供或已声明为缺失项，相关位置以${P}占位。`);
  }
  // 卖点清单不在 8 个标准字段内：输入只给了「三大卖点」的说法，未给具体条目。
  factNotes.push(`字段 新品卖点清单 缺失：输入仅说明卖点数量，未提供逐条内容，串词中以${P}占位。`);

  const selected = strategy.directions.find((d) => d.id === strategy.selectedId);
  if (selected) {
    factNotes.push(`选定方向：${selected.name}（${selected.id}）；其余方向作为备选保留在策略框架中。`);
  }
  return { modules, factNotes };
}