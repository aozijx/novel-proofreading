// 台账与决策 CSV 的行模型类型：字段名与表头、产物 JSON 契约保持一致
export interface RowIssue {
  table: string;
  row: number | null;
  field: string | null;
  message: string;
}

export interface ChapterRow {
  chapter_id: string;
  volume_id: string;
  chapter_no: number | null;
  title: string;
  content_hash: string;
}

export interface EventRow {
  event_id: string;
  chapter_id: string;
  paragraph_id: string;
  category: string;
  subcategory: string;
  tags: string;
  action: string;
  before_text: string;
  after_text: string;
  description: string;
  reason: string;
  anchor_text: string;
  start_offset: number | null;
  end_offset: number | null;
  occurrence: number | null;
  reference_text: string;
  reference_source: string;
  reference_note: string;
  reference_status: string;
  rule_source: string;
  risk_level: string;
  visibility: string;
  target_platform: string;
  change_origin: string;
}

export interface DecisionRow {
  decision_id: string;
  event_id: string;
  status: string;
  action_override: string;
  final_text: string;
  reviewer: string;
  decided_at: string;
  note: string;
  priority: string;
  execution_status: string;
  applied_at: string;
}
