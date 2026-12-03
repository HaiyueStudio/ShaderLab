import {engineExportIssues, portableExportIssues, type EngineTarget} from '../domain/engineExport.js';
import type {ShaderProject} from '../domain/model.js';
import {t} from './i18n.js';

export function engineExportDescription(target: EngineTarget) {
  if (target === 'haiyue') return t('包含 Image、Buffer、Common、静态素材和参数的 Haiyue 纹理组件。');
  return t('包含 Image、Common、二维静态纹理、参数和接入示例。');
}

export function engineExportMessages(project: Readonly<ShaderProject>, target: EngineTarget) {
  if (target === 'haiyue') return engineExportIssues(project);
  return portableExportIssues(project, target).map(issue => issue.location + ' · ' + (
    issue.reason === 'pass' ? t('此目标仅支持单个 Image Pass') :
    issue.reason === 'webp' ? t('请将 WebP 替换为 PNG 或 JPEG') :
    t('请将 {input} 通道替换为二维静态纹理', {input: issue.input ?? ''})
  ));
}
