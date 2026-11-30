'use client';

import React from 'react';
import { FileCheck2 } from 'lucide-react';

export interface SummarySubmittedMeta {
  submitted: boolean;
  submittedAt?: string | null;
  submittedBy?: string | null;
}

/**
 * Safely parse dynamic_data from a project object (handles JSON string or plain object).
 */
export function parseProjectDynamicData(dynamicData: any): Record<string, any> {
  if (!dynamicData) return {};
  if (typeof dynamicData === 'object') return dynamicData;
  try {
    return JSON.parse(dynamicData) || {};
  } catch {
    return {};
  }
}

/**
 * Check whether a project has been marked as "สรุปโครงการส่งแล้ว".
 */
export function isSummarySubmitted(project: any): boolean {
  if (!project) return false;
  const dyn = parseProjectDynamicData(project.dynamic_data);
  return dyn?.summary_submitted === true;
}

/**
 * Extract summary_submitted status along with timestamp and actor metadata.
 */
export function getSummarySubmittedMeta(project: any): SummarySubmittedMeta {
  const dyn = parseProjectDynamicData(project?.dynamic_data);
  return {
    submitted: dyn?.summary_submitted === true,
    submittedAt: dyn?.summary_submitted_at || null,
    submittedBy: dyn?.summary_submitted_by || null,
  };
}

interface SummarySubmittedBadgeProps {
  project: any;
  size?: 'xs' | 'sm';
  className?: string;
}

/**
 * Independent status tag indicating that the project summary has been submitted.
 */
export default function SummarySubmittedBadge({
  project,
  size = 'sm',
  className = '',
}: SummarySubmittedBadgeProps) {
  const meta = getSummarySubmittedMeta(project);
  if (!meta.submitted) return null;

  const titleParts = ['สรุปโครงการส่งแล้ว'];
  if (meta.submittedBy) titleParts.push(`บันทึกโดย ${meta.submittedBy}`);
  if (meta.submittedAt) {
    try {
      const formatted = new Date(meta.submittedAt).toLocaleDateString('th-TH', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
      titleParts.push(`เมื่อ ${formatted}`);
    } catch {
      // ignore invalid date
    }
  }

  const sizeClass =
    size === 'xs'
      ? 'px-2 py-0.5 text-[11px] gap-1'
      : 'px-2.5 py-1 text-xs gap-1.5';

  const iconClass = size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5';

  return (
    <span
      className={`inline-flex items-center font-bold rounded-full bg-violet-100 text-violet-800 border border-violet-300 shadow-2xs shrink-0 ${sizeClass} ${className}`}
      title={titleParts.join(' • ')}
    >
      <FileCheck2 className={`${iconClass} text-violet-600 shrink-0`} />
      <span>สรุปโครงการส่งแล้ว</span>
    </span>
  );
}
