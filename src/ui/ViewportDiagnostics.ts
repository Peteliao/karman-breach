/**
 * @deprecated 已升级为「全维自检诊断中心」`./DiagnosticCenter`。
 * 保留此文件仅作为旧导入路径的兼容转发层。
 */
export {
  openDiagnosticCenter as openViewportDiagnostics,
  closeDiagnosticCenter as closeViewportDiagnostics,
  refreshDiagnosticCenter as refreshViewportDiagnostics,
  isDiagnosticCenterOpen as isViewportDiagnosticsOpen,
  initDiagnosticCenter as initViewportDiagnostics,
  getDiagnosticReport as getViewportDiagnosticsSnapshot,
} from './DiagnosticCenter';
