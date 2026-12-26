// 集中配置结构：与 engine/config.py 的 DEFAULTS 对齐
export interface ProofConfig {
  paths: {
    web: string;
    out: string;
    page: string;
  };
  scan: {
    min_ratio: number;
    min_ratio_fill: number;
  };
  display: {
    context: number;
    limit: number;
  };
  hygiene: {
    skip_dirs: string[];
  };
  reference: {
    source_hints: Record<string, string>;
  };
}
