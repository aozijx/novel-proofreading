// 排版设置控件：顺序、标签、滑块的 min/max/step 与下拉选项全部来自 reader-config.json。
// 视图 HTML 只留一个空容器，控件结构只在这里生成一次，避免与配置各抄一份。
import { READING_PRESETS, SETTING_CONTROLS } from "../../shared/reader-config.js";
import { element } from "../../shared/dom.js";
import type { RangeSettingControl, SelectSettingControl } from "../../types.js";

function sliderField(control: RangeSettingControl): HTMLLabelElement {
  const field = element("label", "reader-setting");
  const head = element("span", "", `${control.label} `);
  const output = element("output");
  output.dataset.output = control.key;
  head.append(output);
  const input = element("input");
  input.type = "range";
  input.dataset.setting = control.key;
  input.min = String(control.range.min);
  input.max = String(control.range.max);
  input.step = String(control.range.step);
  field.append(head, input);
  return field;
}

function selectField(control: SelectSettingControl): HTMLLabelElement {
  const field = element("label", "reader-setting");
  field.append(element("span", "", control.label));
  const select = element("select");
  select.dataset.setting = control.key;
  for (const option of control.options) {
    const node = element("option", "", option.label);
    node.value = option.value;
    select.append(node);
  }
  field.append(select);
  return field;
}

// 阅读配色：预设名与文案同样来自配置，按配置里的顺序排列
function presetField(): HTMLElement {
  const field = element("div", "reader-setting");
  field.append(element("span", "", "阅读配色"));
  const group = element("div", "reader-presets");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "阅读配色");
  for (const [name, preset] of Object.entries(READING_PRESETS)) {
    const button = element("button", "reader-preset", preset.label);
    button.type = "button";
    button.dataset.preset = name;
    button.setAttribute("aria-pressed", "false");
    group.append(button);
  }
  field.append(group);
  return field;
}

function colorField(label: string, key: "color" | "backgroundColor"): HTMLLabelElement {
  const field = element("label", "reader-color-field");
  field.append(element("span", "", label));
  const input = element("input");
  input.type = "color";
  input.dataset.setting = key;
  input.setAttribute("aria-label", `${label}颜色`);
  field.append(input);
  return field;
}

function customColorField(): HTMLElement {
  const field = element("div", "reader-setting");
  field.append(element("span", "", "自定义颜色"));
  const controls = element("div", "reader-color-controls");
  controls.append(colorField("文字", "color"), colorField("背景", "backgroundColor"));
  field.append(controls);
  return field;
}

export function renderSettingControls(container: HTMLElement): void {
  // 传进来的若是整个 #reader-settings 面板，也只替换其中的控件容器，
  // 避免把面板表头与 .reader-settings-body 的内边距一起清掉
  const target = container.matches(".reader-settings-body")
    ? container
    : container.querySelector<HTMLElement>(".reader-settings-body") ?? container;
  const fragment = document.createDocumentFragment();
  for (const control of SETTING_CONTROLS) {
    fragment.append(control.kind === "range" ? sliderField(control) : selectField(control));
  }
  fragment.append(presetField(), customColorField());
  const reset = element("button", "button secondary compact", "恢复默认");
  reset.type = "button";
  reset.dataset.action = "reset-settings";
  fragment.append(reset);
  target.replaceChildren(fragment);
}
