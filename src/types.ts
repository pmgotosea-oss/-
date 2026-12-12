export type Metadata = Record<string, unknown>;
export interface WorkInput { title: string; status: string; summary: string; next_action: string; cover: string; featured: boolean; column: string; format: string; experience_ids: string[] }
export interface Work { id: string; title: string; path: string; status: string; summary: string; nextAction: string; cover: string; featured: boolean; column: string; format: string; order: number; metadata: Metadata; materials: string[]; experienceIds: string[] }
export interface Material { title: string; path: string; summary: string; status: string; source: string; contentIds: string[]; metadata: Metadata }
export interface ReviewInput { facts: string; hypothesis: string; next_test: string }
export interface MetricInput { captured_at: string; window: string; views: string; likes: string; saves: string; comments: string; evidence: string }
export interface Metric { id: string; captured_at: string; window: string; views: number | null; likes: number | null; saves: number | null; comments: number | null; evidence: string }
export interface Publication { id: string; path: string; content_id: string; platform: string; planned_at: string; published_at: string; postUrl: string; metrics: Metric[]; metricIssues: number; review: ReviewInput; reviewedAt: string; metadata: Metadata }
export interface ExperienceInput { title: string; summary: string; scope: string; evidence: string; next_test: string; status: string }
export interface Experience { id: string; title: string; path: string; summary: string; scope: string; evidence: string; nextTest: string; status: string; contentIds: string[]; sourcePublicationId: string; metadata: Metadata }
export interface Snapshot { owner: string; journal: string; works: Work[]; publications: Publication[]; materials: Material[]; knowledge: Experience[] }
export type Page = 'home' | 'materials' | 'ideas' | 'production' | 'review';
