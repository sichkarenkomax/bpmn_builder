import { clearSession, getToken } from './auth';

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  environment: string;
}

export type DiagramType = 'process' | 'choreography';

/** Старые ответы API типа не содержали: считаем их процессом (1.8.1). */
export function diagramTypeLabel(value: DiagramType | string | undefined): string {
  return value === 'choreography' ? 'Хореография' : 'Процесс';
}

export interface DiagramSummary {
  id: string;
  title: string;
  description: string | null;
  status: string;
  diagram_type?: DiagramType;
  folder_id?: string | null;
  deleted_at?: string | null;
  owner_id: string | null;
  etag: string | null;
  current_version_id: string | null;
  version_retention_days?: number | null;
  version_limit?: number | null;
  created_at: string;
  updated_at: string;
}

export interface FolderSummary {
  id: string;
  name: string;
  owner_id: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DiagramList {
  items: DiagramSummary[];
  total: number;
}

export interface VersionSummary {
  id: string;
  diagram_id: string;
  message: string | null;
  reason: 'initial' | 'manual' | 'participant_left' | 'restore' | 'autosave' | string;
  pinned: boolean;
  author_id: string | null;
  author_name: string | null;
  size: number;
  is_current: boolean;
  created_at: string;
}

export interface VersionFieldChange {
  field: string;
  before: string | null;
  after: string | null;
}

export interface VersionElementChange {
  id: string;
  type: string;
  name: string | null;
  fields: VersionFieldChange[];
}

export interface AttachmentSummary {
  id: string;
  diagram_id: string;
  element_id: string | null;
  filename: string;
  content_type: string | null;
  size: number;
  previewable: boolean;
  created_at: string;
}

export interface VersionDiff {
  base_id: string;
  target_id: string;
  added: VersionElementChange[];
  removed: VersionElementChange[];
  changed: VersionElementChange[];
  truncated: boolean;
}

export interface ValidationFinding {
  rule_id: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  element_id: string | null;
  element_name: string | null;
  line: number | null;
  column: number | null;
  hint: string | null;
}

export interface ValidationReport {
  valid: boolean;
  summary: { errors: number; warnings: number; infos: number };
  findings: ValidationFinding[];
  duration_ms: number;
  schema_version: string;
  config_errors?: string[];
}

export interface ValidationRuleInfo {
  rule_id: string;
  category: string;
  default_severity: ValidationFinding['severity'];
  title: string;
  description: string;
  group: string | null;
}

export interface ValidationOptions {
  /** Разово включить или выключить набор рекомендаций. */
  style?: 'on' | 'off';
  /** Разово перевести рекомендации в предупреждения. */
  strict?: boolean;
  /** Разово отключить отдельные рекомендации BPMN-STYLE-*. */
  styleDisabled?: string[];
  /** Чем проверять ветку BPMN-GATEWAY-001: условием или названием. */
  branchCondition?: 'expression' | 'name';
}

export interface AuthUser {
  id: string;
  email: string | null;
  display_name: string;
  is_admin: boolean;
  is_anonymous: boolean;
}

export interface AuthSession {
  token: string;
  expires_at: string;
  user: AuthUser;
}

export const API_BASE: string =
  (import.meta.env['VITE_API_BASE'] as string | undefined) ?? '/api/v1';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function withAuth(init?: RequestInit): RequestInit {
  const token = getToken();
  if (!token) {
    return init ?? {};
  }
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return { ...init, headers };
}

/** 401 на закрытом API: локальную сессию пора переоформить. */
function handleUnauthorized(path: string, status: number): void {
  if (status !== 401 || path.startsWith('/auth/')) {
    return;
  }
  clearSession();
  if (window.location.pathname !== '/auth') {
    window.location.assign('/auth');
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, withAuth(init));
  if (!response.ok) {
    handleUnauthorized(path, response.status);
    let detail: unknown;
    try {
      detail = await response.json();
    } catch {
      detail = await response.text();
    }
    throw new ApiError(response.status, `Запрос ${path} вернул ${response.status}`, detail);
  }
  return (await response.json()) as T;
}

/** Общий API-клиент для модулей: модуль не тянет внутренности редактора. */
export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  return request<T>(path, init);
}

export async function apiRequestNoContent(path: string, init?: RequestInit): Promise<void> {
  return requestNoContent(path, init);
}

async function requestNoContent(path: string, init?: RequestInit): Promise<void> {
  const response = await fetch(`${API_BASE}${path}`, withAuth(init));
  if (!response.ok) {
    handleUnauthorized(path, response.status);
    let detail: unknown;
    try {
      detail = await response.json();
    } catch {
      detail = await response.text();
    }
    throw new ApiError(response.status, `Запрос ${path} вернул ${response.status}`, detail);
  }
}

export function login(email: string, password: string): Promise<AuthSession> {
  return request<AuthSession>('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

export function register(
  email: string,
  password: string,
  displayName: string,
): Promise<AuthSession> {
  return request<AuthSession>('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, display_name: displayName || null }),
  });
}

export function fetchMe(signal?: AbortSignal): Promise<AuthUser> {
  return request<AuthUser>('/auth/me', { signal });
}

export function logout(): Promise<void> {
  return requestNoContent('/auth/logout', { method: 'POST' });
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>('/health', { signal });
}

export function fetchDiagrams(
  signal?: AbortSignal,
  options: { trashed?: boolean } = {},
): Promise<DiagramList> {
  const suffix = options.trashed ? '&trashed=true' : '';
  return request<DiagramList>(`/diagrams?limit=100${suffix}`, { signal });
}

export function fetchFolders(signal?: AbortSignal): Promise<FolderSummary[]> {
  return request<FolderSummary[]>('/folders', { signal });
}

export function createFolder(name: string, parentId?: string | null): Promise<FolderSummary> {
  return request<FolderSummary>('/folders', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, parent_id: parentId ?? null }),
  });
}

export function renameFolder(id: string, name: string): Promise<FolderSummary> {
  return request<FolderSummary>(`/folders/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export function moveFolder(id: string, parentId: string | null): Promise<FolderSummary> {
  return request<FolderSummary>(`/folders/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ parent_id: parentId }),
  });
}

export function deleteFolder(id: string): Promise<void> {
  return requestNoContent(`/folders/${id}`, { method: 'DELETE' });
}

export type DiagramBulkAction = 'delete' | 'restore' | 'move';

export function bulkDiagrams(
  action: DiagramBulkAction,
  ids: string[],
  folderId?: string | null,
): Promise<{ updated: number }> {
  const payload: { action: DiagramBulkAction; ids: string[]; folder_id?: string | null } = {
    action,
    ids,
  };
  if (action === 'move') {
    payload.folder_id = folderId ?? null;
  }
  return request<{ updated: number }>('/diagrams/bulk', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchDiagram(id: string, signal?: AbortSignal): Promise<DiagramSummary> {
  return request<DiagramSummary>(`/diagrams/${id}`, { signal });
}

export async function fetchDiagramXml(id: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(`${API_BASE}/diagrams/${id}/bpmn`, withAuth({ signal }));
  if (!response.ok) {
    handleUnauthorized(`/diagrams/${id}/bpmn`, response.status);
    throw new ApiError(response.status, `Не удалось загрузить XML: ${response.status}`);
  }
  return response.text();
}

export async function fetchVersionXml(
  id: string,
  versionId: string,
  signal?: AbortSignal,
): Promise<string> {
  const init = withAuth({ signal });
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/xml');
  const response = await fetch(`${API_BASE}/diagrams/${id}/versions/${versionId}/xml`, {
    ...init,
    headers,
  });
  if (!response.ok) {
    handleUnauthorized(`/diagrams/${id}/versions/${versionId}/xml`, response.status);
    throw new ApiError(response.status, `Не удалось загрузить версию: ${response.status}`);
  }
  return response.text();
}

export function fetchVersions(id: string, signal?: AbortSignal): Promise<VersionSummary[]> {
  return request<VersionSummary[]>(`/diagrams/${id}/versions?limit=50`, { signal });
}

export function fetchVersionDiff(
  id: string,
  base: string,
  target: string,
  signal?: AbortSignal,
): Promise<VersionDiff> {
  const query = new URLSearchParams({ base, target });
  return request<VersionDiff>(`/diagrams/${id}/versions/diff?${query.toString()}`, { signal });
}

export function createVersion(id: string, message?: string): Promise<VersionSummary> {
  return request<VersionSummary>(`/diagrams/${id}/versions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: message || null }),
  });
}

export function restoreVersion(
  id: string,
  versionId: string,
): Promise<{ etag: string; version_id: string }> {
  return request<{ etag: string; version_id: string }>(
    `/diagrams/${id}/versions/${versionId}/restore`,
    { method: 'POST' },
  );
}

export function fetchAttachments(
  id: string,
  elementId?: string | null,
  signal?: AbortSignal,
): Promise<AttachmentSummary[]> {
  const query = elementId ? `?${new URLSearchParams({ element_id: elementId }).toString()}` : '';
  return request<AttachmentSummary[]>(`/diagrams/${id}/attachments${query}`, { signal });
}

export function uploadAttachment(
  id: string,
  file: File,
  elementId?: string | null,
): Promise<AttachmentSummary> {
  const body = new FormData();
  body.append('file', file);
  if (elementId) {
    body.append('element_id', elementId);
  }
  return request<AttachmentSummary>(`/diagrams/${id}/attachments`, { method: 'POST', body });
}

export function updateVersionPin(
  id: string,
  versionId: string,
  pinned: boolean,
): Promise<VersionSummary> {
  return request<VersionSummary>(`/diagrams/${id}/versions/${versionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pinned }),
  });
}

export function deleteVersion(id: string, versionId: string): Promise<void> {
  return requestNoContent(`/diagrams/${id}/versions/${versionId}`, { method: 'DELETE' });
}

export function deleteAttachment(id: string, attachmentId: string): Promise<void> {
  return requestNoContent(`/diagrams/${id}/attachments/${attachmentId}`, { method: 'DELETE' });
}

export async function fetchAttachmentBlob(id: string, attachmentId: string): Promise<Blob> {
  const path = `/diagrams/${id}/attachments/${attachmentId}/content`;
  const response = await fetch(`${API_BASE}${path}`, withAuth());
  if (!response.ok) {
    handleUnauthorized(path, response.status);
    throw new ApiError(response.status, `Не удалось открыть вложение: ${response.status}`);
  }
  return response.blob();
}

export function fetchValidation(
  id: string,
  signal?: AbortSignal,
  options: ValidationOptions = {},
): Promise<ValidationReport> {
  const query = new URLSearchParams();
  if (options.style) {
    query.set('style', options.style);
  }
  if (options.strict !== undefined) {
    query.set('strict', String(options.strict));
  }
  if (options.styleDisabled && options.styleDisabled.length > 0) {
    query.set('style_disabled', options.styleDisabled.join(','));
  }
  if (options.branchCondition) {
    query.set('branch_condition', options.branchCondition);
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return request<ValidationReport>(`/diagrams/${id}/validate${suffix}`, {
    method: 'POST',
    signal,
  });
}

export function fetchValidationRules(signal?: AbortSignal): Promise<ValidationRuleInfo[]> {
  return request<ValidationRuleInfo[]>('/diagrams/validation/rules', { signal });
}

export type SimulationVariable = boolean | number | string;

export interface SimulationStep {
  index: number;
  token: number;
  node_id: string;
  node_name: string | null;
  node_type: string;
  action: 'completed' | 'waiting';
  flow_id: string | null;
  message: string | null;
  wait_ms: number | null;
  /** Значения переменных после шага. */
  variables: Record<string, SimulationVariable>;
  /** Переменные, которые изменил этот шаг. */
  changed: string[];
}

export interface SimulationBranch {
  flow_id: string;
  flow_name: string | null;
  target_id: string;
  target_name: string | null;
  condition: string | null;
}

export interface SimulationDecision {
  node_id: string;
  node_name: string | null;
  node_type: string;
  reason: 'manual' | 'no_conditions' | 'variables_missing' | 'no_match';
  branches: SimulationBranch[];
}

export interface SimulationCycle {
  node_ids: string[];
  labels: string[];
  start_index: number;
  occurrences: number;
}

export interface SimulationReport {
  schema_version: string;
  completed: boolean;
  steps: SimulationStep[];
  counts: Record<string, number>;
  tokens_started: number;
  tokens_completed: number;
  max_steps: number;
  decision: SimulationDecision | null;
  truncated: boolean;
  cycle: SimulationCycle | null;
}

export function simulateDiagram(
  id: string,
  variables: Record<string, SimulationVariable> = {},
  choices: Record<string, string> = {},
  signal?: AbortSignal,
  manualBranches = false,
  manualCycles = 1,
): Promise<SimulationReport> {
  return request<SimulationReport>(`/diagrams/${id}/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      variables,
      choices,
      manual_branches: manualBranches,
      manual_cycles: manualCycles,
    }),
    signal,
  });
}

export interface SimulationRun {
  id: string;
  diagram_id: string;
  version_id: string | null;
  variables: Record<string, SimulationVariable>;
  choices: Record<string, string>;
  report: SimulationReport;
  created_at: string;
}

export interface SimulationTestCase {
  id: string;
  diagram_id: string;
  name: string;
  version_id: string | null;
  variables: Record<string, SimulationVariable>;
  choices: Record<string, string>;
  expected_steps: string[];
  expected_variables: Record<string, SimulationVariable>;
  created_at: string;
  updated_at: string;
}

export interface SimulationStepDiff {
  index: number;
  expected: string | null;
  actual: string | null;
}

export interface SimulationVariableDiff {
  name: string;
  expected: SimulationVariable | null;
  actual: SimulationVariable | null;
}

export interface SimulationTestCaseResult {
  passed: boolean;
  report: SimulationReport;
  step_diffs: SimulationStepDiff[];
  variable_diffs: SimulationVariableDiff[];
}

export function saveSimulationRun(
  id: string,
  variables: Record<string, SimulationVariable> = {},
  choices: Record<string, string> = {},
  manualBranches = false,
  manualCycles = 1,
): Promise<SimulationRun> {
  return request<SimulationRun>(`/diagrams/${id}/simulation-runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      variables,
      choices,
      manual_branches: manualBranches,
      manual_cycles: manualCycles,
    }),
  });
}

export function fetchSimulationRuns(id: string): Promise<SimulationRun[]> {
  return request<SimulationRun[]>(`/diagrams/${id}/simulation-runs`);
}

export function deleteSimulationRun(id: string, runId: string): Promise<void> {
  return requestNoContent(`/diagrams/${id}/simulation-runs/${runId}`, { method: 'DELETE' });
}

export function fetchSimulationTestCases(id: string): Promise<SimulationTestCase[]> {
  return request<SimulationTestCase[]>(`/diagrams/${id}/test-cases`);
}

export function createSimulationTestCase(
  id: string,
  payload: {
    name: string;
    variables: Record<string, SimulationVariable>;
    choices: Record<string, string>;
    expected_steps: string[];
    expected_variables: Record<string, SimulationVariable>;
  },
): Promise<SimulationTestCase> {
  return request<SimulationTestCase>(`/diagrams/${id}/test-cases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateSimulationTestCase(
  id: string,
  caseId: string,
  payload: {
    name?: string;
    variables?: Record<string, SimulationVariable>;
    choices?: Record<string, string>;
    expected_steps?: string[];
    expected_variables?: Record<string, SimulationVariable>;
    version_id?: string | null;
  },
): Promise<SimulationTestCase> {
  return request<SimulationTestCase>(`/diagrams/${id}/test-cases/${caseId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteSimulationTestCase(id: string, caseId: string): Promise<void> {
  return requestNoContent(`/diagrams/${id}/test-cases/${caseId}`, { method: 'DELETE' });
}

export function runSimulationTestCase(
  id: string,
  caseId: string,
): Promise<SimulationTestCaseResult> {
  return request<SimulationTestCaseResult>(`/diagrams/${id}/test-cases/${caseId}/run`, {
    method: 'POST',
  });
}

export async function downloadValidationReport(id: string): Promise<Blob> {
  const response = await fetch(`${API_BASE}/diagrams/${id}/validation/report.docx`);
  if (!response.ok) {
    throw new ApiError(response.status, `Отчёт вернул ${response.status}`);
  }
  return response.blob();
}

export async function saveDiagramXml(
  id: string,
  xml: string,
  etag: string | null,
  signal?: AbortSignal,
): Promise<{ etag: string; version_id: string }> {
  const response = await fetch(`${API_BASE}/diagrams/${id}/bpmn`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/xml',
      ...(etag ? { 'If-Match': `"${etag}"` } : {}),
    },
    body: xml,
    signal,
  });

  if (!response.ok) {
    let detail: unknown;
    try {
      detail = await response.json();
    } catch {
      detail = await response.text();
    }
    throw new ApiError(response.status, `Сохранение вернуло ${response.status}`, detail);
  }
  return (await response.json()) as { etag: string; version_id: string };
}

export type ServerExportFormat = 'json' | 'csv' | 'xlsx' | 'docx' | 'pdf';

export interface ExportJobSummary {
  id: string;
  diagram_id: string;
  format: ServerExportFormat;
  status: 'queued' | 'running' | 'done' | 'failed';
  progress: number;
  error: string | null;
  size: number;
  created_at: string;
  finished_at: string | null;
}

export function createExportJob(
  id: string,
  format: ServerExportFormat,
  xml: string,
  options: {
    pngBase64?: string;
    svg?: string;
    page?: 'A4' | 'A3';
    orientation?: 'portrait' | 'landscape';
  } = {},
): Promise<ExportJobSummary> {
  return request<ExportJobSummary>(`/diagrams/${id}/exports/${format}/jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      xml,
      png_base64: options.pngBase64 ?? null,
      svg: options.svg ?? null,
      page: options.page ?? 'A4',
      orientation: options.orientation ?? 'portrait',
    }),
  });
}

export function fetchExportJobs(id: string): Promise<ExportJobSummary[]> {
  return request<ExportJobSummary[]>(`/diagrams/${id}/exports/jobs`);
}

export function fetchExportJob(id: string, jobId: string): Promise<ExportJobSummary> {
  return request<ExportJobSummary>(`/diagrams/${id}/exports/jobs/${jobId}`);
}

export async function downloadExportJob(id: string, jobId: string): Promise<Blob> {
  const response = await fetch(`${API_BASE}/diagrams/${id}/exports/jobs/${jobId}/download`);
  if (!response.ok) {
    throw new ApiError(response.status, `Скачивание вернуло ${response.status}`);
  }
  return response.blob();
}

export async function exportServerDocument(
  id: string,
  format: ServerExportFormat,
  xml: string,
  options: {
    pngBase64?: string;
    svg?: string;
    page?: 'A4' | 'A3';
    orientation?: 'portrait' | 'landscape';
  } = {},
): Promise<Blob> {
  const response = await fetch(`${API_BASE}/diagrams/${id}/exports/${format}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      xml,
      png_base64: options.pngBase64 ?? null,
      svg: options.svg ?? null,
      page: options.page ?? 'A4',
      orientation: options.orientation ?? 'portrait',
    }),
  });
  if (!response.ok) {
    let detail: unknown;
    try {
      detail = await response.json();
    } catch {
      detail = await response.text();
    }
    throw new ApiError(response.status, `Экспорт вернул ${response.status}`, detail);
  }
  return response.blob();
}

export interface DiagramComment {
  id: string;
  diagram_id: string;
  element_id: string | null;
  body: string;
  author_id: string | null;
  resolved_at: string | null;
  created_at: string;
}

export type CommentStatus = 'all' | 'open' | 'resolved';

export interface CommentPage {
  items: DiagramComment[];
  total: number;
  limit: number;
  offset: number;
}

export interface CommentQuery {
  elementId?: string | null;
  status?: CommentStatus;
  authorId?: string | null;
  limit?: number;
  offset?: number;
}

export function fetchComments(
  diagramId: string,
  query: CommentQuery = {},
  signal?: AbortSignal,
): Promise<CommentPage> {
  const params = new URLSearchParams();
  if (query.elementId !== undefined && query.elementId !== null) {
    params.set('element_id', query.elementId);
  }
  if (query.status && query.status !== 'all') {
    params.set('status', query.status);
  }
  if (query.authorId) {
    params.set('author_id', query.authorId);
  }
  params.set('limit', String(query.limit ?? 50));
  params.set('offset', String(query.offset ?? 0));
  return request<CommentPage>(`/diagrams/${diagramId}/comments?${params.toString()}`, { signal });
}

export interface CommentSubscription {
  element_id: string | null;
  subscribed: boolean;
}

export function fetchCommentSubscription(
  diagramId: string,
  elementId: string | null,
  signal?: AbortSignal,
): Promise<CommentSubscription> {
  const params = new URLSearchParams();
  if (elementId !== null) {
    params.set('element_id', elementId);
  }
  return request<CommentSubscription>(
    `/diagrams/${diagramId}/comment-subscription?${params.toString()}`,
    { signal },
  );
}

export function setCommentSubscription(
  diagramId: string,
  elementId: string | null,
  subscribed: boolean,
): Promise<CommentSubscription> {
  return request<CommentSubscription>(`/diagrams/${diagramId}/comment-subscription`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ element_id: elementId, subscribed }),
  });
}

export interface NotificationItem {
  id: string;
  kind: 'mention' | 'comment';
  diagram_id: string;
  diagram_title: string;
  comment_id: string;
  element_id: string | null;
  author_id: string | null;
  author_name: string | null;
  body: string;
  created_at: string;
  read_at: string | null;
}

export interface NotificationPage {
  items: NotificationItem[];
  total: number;
  unread: number;
  limit: number;
  offset: number;
}

export function fetchNotifications(
  options: { unreadOnly?: boolean; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<NotificationPage> {
  const params = new URLSearchParams();
  params.set('limit', String(options.limit ?? 20));
  params.set('offset', String(options.offset ?? 0));
  if (options.unreadOnly) {
    params.set('unread_only', 'true');
  }
  return request<NotificationPage>(`/notifications?${params.toString()}`, { signal });
}

export function markNotificationRead(id: string, read = true): Promise<void> {
  return requestNoContent(`/notifications/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ read }),
  });
}

export function markAllNotificationsRead(): Promise<{ updated: number }> {
  return request<{ updated: number }>('/notifications/read-all', { method: 'POST' });
}

export function createComment(
  diagramId: string,
  elementId: string | null,
  body: string,
  signal?: AbortSignal,
): Promise<DiagramComment> {
  return request<DiagramComment>(`/diagrams/${diagramId}/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ element_id: elementId, body }),
    signal,
  });
}

export function updateComment(
  diagramId: string,
  commentId: string,
  patch: { body?: string; resolved?: boolean },
  signal?: AbortSignal,
): Promise<DiagramComment> {
  return request<DiagramComment>(`/diagrams/${diagramId}/comments/${commentId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
    signal,
  });
}

export async function deleteComment(
  diagramId: string,
  commentId: string,
  signal?: AbortSignal,
): Promise<void> {
  return requestNoContent(`/diagrams/${diagramId}/comments/${commentId}`, {
    method: 'DELETE',
    signal,
  });
}

export function updateDiagram(
  id: string,
  patch: {
    title?: string;
    description?: string;
    status?: 'draft' | 'approved' | 'archived';
    version_retention_days?: number | null;
    version_limit?: number | null;
  },
): Promise<DiagramSummary> {
  return request<DiagramSummary>(`/diagrams/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function createDiagram(
  title: string,
  bpmnXml?: string,
  signal?: AbortSignal,
): Promise<DiagramSummary> {
  return request<DiagramSummary>('/diagrams', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title, bpmn_xml: bpmnXml ?? null }),
    signal,
  });
}
