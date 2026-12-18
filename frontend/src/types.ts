// Shared API types for SQL-Sniffer. Shapes mirror the Express + Python ML backend.

export interface HealthResponse {
  status: string
  version: string
  model_loaded: boolean
  storage?: string
  monitor_running?: boolean
}

export interface FeatureContribution {
  feature: string
  label: string
  kind: 'token' | 'bigram' | 'char-ngram' | 'feature' | string
  weight: number
  value: number
  contribution: number
}

export interface ScanEvent {
  id: number
  query: string
  normalized_query?: string | null
  obfuscation_flags?: string[]
  prediction: 0 | 1
  confidence: number
  verdict: 'Suspicious' | 'Normal' | string
  attack_type: string | null
  attack_type_method?: string | null
  explanation?: FeatureContribution[]
  latency_ms?: number
  ts: string
  method: string | null
  path: string | null
  source: string | null
  user_agent?: string | null
  log_line?: string | null
}

export interface EventFilterParams {
  limit?: number
  verdict?: 'Suspicious' | 'Normal' | 'all'
  attack_type?: string
  min_risk?: number
  q?: string
  hours?: number
}

export interface EventsResponse {
  events: ScanEvent[]
}

export interface BatchScanResponse {
  total: number
  attacks: number
  normal: number
  attack_rate: number
  avg_latency_ms: number
  elapsed_ms: number
  results: ScanEvent[]
}

export interface MonitorStatus {
  running: boolean
  log_path: string
  lines_processed: number
  threats_found: number
  last_error: string | null
  started_at: string | null
}

export interface ConfusionMatrix {
  tn: number
  fp: number
  fn: number
  tp: number
}

export interface CurvePoint {
  x: number
  y: number
}

export interface ModelComparisonRow {
  id: string
  name: string
  type: string
  is_deployed: boolean
  accuracy: number
  precision: number
  recall: number
  f1: number
  fpr: number
  roc_auc: number
  pr_auc: number
  confusion_matrix: ConfusionMatrix
  samples: number
  train_seconds: number
  latency_ms: number
  model_size_kb: number
  roc_curve: CurvePoint[]
  pr_curve: CurvePoint[]
}

export interface MeanStd {
  mean: number
  std: number
}

export interface CvModelSummary {
  accuracy: MeanStd
  precision: MeanStd
  recall: MeanStd
  f1: MeanStd
  roc_auc: MeanStd
}

export interface ThresholdRow {
  threshold: number
  precision: number
  recall: number
  f1: number
  fpr: number
  tp: number
  fp: number
  fn: number
  tn: number
}

export interface AblationVariant {
  held_out: {
    accuracy: number
    precision: number
    recall: number
    f1: number
    fpr: number
    roc_auc: number
    pr_auc: number
  }
  obfuscation: {
    accuracy: number
    precision: number
    recall: number
    f1: number
    fpr: number
    samples: number
    confusion_matrix: ConfusionMatrix
    by_category: Record<string, { total: number; correct: number; accuracy: number }>
  }
}

export interface ModelResponse {
  generated_at?: string
  python_version?: string
  engine_note?: string
  attack_type_note?: string
  model: string
  model_params?: {
    solver?: string
    epochs?: number
    l2?: number
    class_weight?: string
    default_threshold?: number
    recommended_threshold_fpr_lt_1pct?: number
  }
  features: {
    n_features: number
    active_weights?: number
    structural_features?: number
    vectorizer?: string
    model_size_kb?: number
  }
  dataset?: {
    file: string
    raw_rows: number
    unique_rows: number
    duplicates_removed: number
    label_conflicts_dropped: number
    positive_rows: number
    negative_rows: number
    train_size: number
    test_size: number
    leakage_overlap: number
  }
  headline: {
    accuracy: number
    precision: number
    recall: number
    f1: number
    fpr: number
    roc_auc: number
    pr_auc: number
    latency_ms: number
    model_size_kb: number
  }
  experiment_1: {
    accuracy: number
    precision: number
    recall: number
    f1: number
    fpr: number
    roc_auc: number
    pr_auc: number
    confusion_matrix: ConfusionMatrix
    samples: number
    train_size?: number
    test_size?: number
  }
  comparison?: ModelComparisonRow[]
  cross_validation?: Record<string, CvModelSummary>
  threshold_tuning?: ThresholdRow[]
  recommended_threshold?: ThresholdRow
  ablation?: {
    raw: AblationVariant
    normalized: AblationVariant
    obfuscation_samples: number
  }
}

export interface TimeseriesBucket {
  bucket: string
  hour: string
  attacks: number
  normal: number
}

export interface ByType {
  type: string
  count: number
}

export interface StatsResponse {
  totals: {
    requests: number
    attacks: number
    normal: number
    attack_rate: number
  }
  last_24h: { attacks: number }
  timeseries: TimeseriesBucket[]
  by_type: ByType[]
  model?: ModelResponse['headline']
}
