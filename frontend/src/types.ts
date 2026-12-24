// Shared API types for SQL-Sniffer. Shapes mirror the FastAPI + scikit-learn backend.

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

export interface ModelComparisonVerdict {
  id: string
  name: string
  prediction: 0 | 1
  verdict: 'Suspicious' | 'Normal' | string
  confidence: number
  attack_type: string | null
  latency_ms: number
  matched_rules?: string[] | null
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
  model_id?: string | null
  threshold?: number | null
  comparison?: ModelComparisonVerdict[]
  ts: string
  method: string | null
  path: string | null
  source: string | null
  user_agent?: string | null
  log_line?: string | null
  ground_truth?: 0 | 1 | null
  outcome?: 'TP' | 'TN' | 'FP' | 'FN' | null
}

export type ReviewFilter =
  | 'all'
  | 'unreviewed'
  | 'reviewed'
  | 'normal'
  | 'suspicious'
  | 'tp'
  | 'tn'
  | 'fp'
  | 'fn'

export interface EventFilterParams {
  page?: number
  page_size?: number
  verdict?: 'Suspicious' | 'Normal' | 'all'
  attack_type?: string
  source?: string
  min_risk?: number
  q?: string
  hours?: number
  review?: ReviewFilter
}

export interface EventsResponse {
  events: ScanEvent[]
  total?: number
  page?: number
  page_size?: number
  total_pages?: number
  truncated?: boolean
}

export interface ConfusionSummary {
  labeled_count: number
  tp: number
  tn: number
  fp: number
  fn: number
  accuracy: number | null
  precision: number | null
  recall: number | null
  f1: number | null
  fpr: number | null
}

export interface BatchScanResponse {
  total: number
  attacks: number
  normal: number
  attack_rate: number
  avg_latency_ms: number
  elapsed_ms: number
  model_id?: string
  threshold?: number
  confusion?: ConfusionSummary | null
  truncated?: boolean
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
  threshold_tuning?: ThresholdRow[]
  recommended_threshold?: ThresholdRow
  high_recall_threshold?: ThresholdRow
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

export interface OodModelRow {
  id: string
  name: string
  accuracy: number
  precision: number
  recall: number
  f1: number
  fpr: number
  confusion_matrix: ConfusionMatrix
}

export interface SimilarityAudit {
  unique_train_templates: number
  unique_test_templates: number
  mean_max_cosine: number
  cosine_sample_size?: number
  template_overlap: {
    all_count: number
    all_total: number
    all_pct: number
    malicious_count: number
    malicious_total: number
    malicious_pct: number
    benign_count: number
    benign_total: number
    benign_pct: number
  }
  cosine_near_duplicates: Array<{
    threshold: number
    all_pct: number
    all_count: number
    malicious_pct: number
    benign_pct: number
  }>
}

export interface GroupShuffleRow {
  id: string
  name: string
  accuracy: number
  precision: number
  recall: number
  f1: number
  fpr: number
  roc_auc: number
  pr_auc: number
  confusion_matrix: ConfusionMatrix
}

export interface GroupEvaluation {
  grouping_method: string
  unique_groups: number
  group_shuffle_train_size: number
  group_shuffle_test_size: number
  group_shuffle_overlap: number
  shuffle_split: GroupShuffleRow[]
  group_kfold: Record<string, CvModelSummary>
}

export interface ExternalBenchmarkInfo {
  id: string
  name: string
  filename: string
  license: string
  doi: string
  source_url: string
  description: string
  rows: number
  positives: number
  negatives: number
  overlap_with_train: number
  overlap_pct: number
}

export interface ExternalBenchmarkModelMetrics {
  name: string
  tp: number
  tn: number
  fp: number
  fn: number
  accuracy: number
  precision: number | null
  recall: number | null
  f1: number | null
  fpr: number | null
  roc_auc: number | null
  pr_auc: number | null
  elapsed_ms: number
  avg_latency_ms: number
}

export interface ExternalBenchmarkDatasetResult {
  id: string
  name: string
  file: string
  kind: string
  description: string
  rows: number
  positives: number
  negatives: number
  single_class: boolean
  overlap_with_train: number
  overlap_pct: number
  models: Record<string, ExternalBenchmarkModelMetrics>
}

export interface ExternalBenchmarkResultsResponse {
  generated_at: string | null
  threshold: number
  train_dataset?: string
  models: Array<{ id: string; name: string }>
  datasets: ExternalBenchmarkDatasetResult[]
}

export interface ExternalEvalErrorSample {
  query: string
  normalized_query: string
  confidence: number
  category: string | null
}

export interface ExternalEvalProgress {
  done: number
  total: number
  tp: number
  tn: number
  fp: number
  fn: number
}

export interface ExternalEvalResponse {
  timezone?: string
  exported_at?: string
  dataset: {
    id: string
    name: string
    license: string | null
    doi: string | null
    source_url: string | null
    description: string
  }
  model_id: string
  threshold: number
  total: number
  positives: number
  negatives: number
  overlap_with_train: number
  overlap_pct: number
  elapsed_ms: number
  avg_latency_ms: number
  tp: number
  tn: number
  fp: number
  fn: number
  accuracy: number
  precision: number
  recall: number
  f1: number
  fpr: number
  roc_auc: number
  pr_auc: number
  by_category: Array<{
    category: string
    total: number
    correct: number
    positives: number
    negatives: number
    accuracy: number
  }>
  sample_fp: ExternalEvalErrorSample[]
  sample_fn: ExternalEvalErrorSample[]
}

export interface ModelResponse {
  generated_at?: string
  python_version?: string
  sklearn_version?: string
  engine_note?: string
  attack_type_note?: string
  model: string
  model_params?: {
    solver?: string
    C?: number
    max_iter?: number
    class_weight?: string
    default_threshold?: number
    recommended_threshold_fpr_lt_1pct?: number
    high_recall_threshold_fpr_lt_1pct?: number
  }
  features: {
    n_features: number
    active_weights?: number
    structural_features?: number
    vectorizer?: string
    vectorizer_size_kb?: number
    model_size_kb?: number
  }
  dataset?: {
    file: string
    is_custom?: boolean
    raw_rows: number
    unique_rows: number
    duplicates_removed: number
    label_conflicts_dropped: number
    skipped_rows?: number
    positive_rows: number
    negative_rows: number
    train_size: number
    test_size: number
    leakage_overlap: number
    bias_audit?: {
      benign_with_select: number
      benign_with_union_select: number
      benign_with_wp_prefix: number
    }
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
  hard_negative_augmentation?: {
    count: number
    generator?: string
    seed?: number
    applied_to?: string
    external_overlap?: number
  }
  cross_validation?: Record<string, CvModelSummary>
  similarity_audit?: SimilarityAudit
  group_evaluation?: GroupEvaluation
  threshold_tuning?: ThresholdRow[]
  recommended_threshold?: ThresholdRow
  high_recall_threshold?: ThresholdRow
  ablation?: {
    raw: AblationVariant
    normalized: AblationVariant
    obfuscation_samples: number
  }
  ood_benchmark?: {
    samples: number
    note: string
    models: OodModelRow[]
  }
  figures?: string[]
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

export interface ReviewMetrics {
  unreviewed: number
  reviewed: number
  tp: number
  tn: number
  fp: number
  fn: number
  accuracy: number | null
  precision: number | null
  recall: number | null
  f1: number | null
  fpr: number | null
}

export interface StatsResponse {
  totals: {
    requests: number
    attacks: number
    normal: number
    attack_rate: number
  }
  review_metrics?: ReviewMetrics
  last_24h: { attacks: number }
  timeseries: TimeseriesBucket[]
  by_type: ByType[]
  model?: ModelResponse['headline']
}

export interface AlertSettings {
  notify_enabled: boolean
  active_recipients: string[]
  enabled_sources: string[]
  min_risk: number
  cooldown_seconds: number
  digest_enabled: boolean
  digest_interval_minutes: number
  pending_digest_count: number
  smtp_enabled: boolean
  smtp_configured: boolean
  smtp_host: string
  smtp_port: number
  smtp_encryption: 'STARTTLS' | 'SSL/TLS' | 'None' | string
  smtp_username: string
  password_set: boolean
  password_encrypted: boolean
  password_decrypt_error?: boolean
  sender_email: string
  recipients: string[]
  available_sources: string[]
}

export interface AlertLogItem {
  id: number
  ts: string
  kind: 'detection' | 'batch_summary' | 'digest' | 'test' | string
  source: string | null
  recipients: string[]
  subject: string
  risk_pct: number | null
  event_count: number
  status: 'sent' | 'failed' | 'suppressed' | string
  error: string | null
}

export interface AlertHistoryResponse {
  items: AlertLogItem[]
  total: number
  page?: number
  page_size?: number
  total_pages?: number
}

export interface ClearAllResponse {
  status: string
  cleared_events: number
  cleared_alert_logs: number
  smtp_reset: boolean
  detection_settings_reset: boolean
  monitor_stopped: boolean
}

export interface DetectionSettings {
  default_model_id: string
  default_threshold: number
  available_models: Array<{ id: string; name: string }>
}

export interface CustomTrainStats {
  raw_rows: number
  unique_rows: number
  duplicates_removed: number
  label_conflicts_dropped: number
  skipped_rows: number
  train_size: number
  test_size: number
  positive_rows: number
  negative_rows: number
}

export interface TrainingProfile {
  id: string
  name: string
  dataset_file: string
  is_default: boolean
  unique_rows: number | null
  train_size: number | null
  test_size: number | null
  best_f1: number | null
  created_at: string | null
}

export interface CustomTrainStatus {
  job_id: string | null
  status: 'idle' | 'running' | 'completed' | 'cancelled' | 'failed'
  dataset_name: string | null
  profile_name: string | null
  saved_profile_id: string | null
  pct: number
  stage: string
  detail: string
  stats: CustomTrainStats | null
  error: string | null
  started_at: number | null
  finished_at: number | null
  elapsed_seconds: number | null
  active_dataset: string | null
  active_profile_id: string
  active_profile_name: string
  is_custom: boolean
  profiles: TrainingProfile[]
}

