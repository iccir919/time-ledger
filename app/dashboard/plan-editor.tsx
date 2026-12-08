"use client";

import type { CategoryGroup } from "@/components/category-select";
import PlanBlockDialog, { type BlockDraft } from "@/app/budget/plan-block-dialog";

// What the Today card's edit popup needs, passed down from the dashboard
export type EditorSettings = {
  today: string;
  // "Tue, Dec 1", for the popup's day
  todayLabel: string;
  groups: CategoryGroup[];
  timeZone: string;
  canPlan: boolean;
  canLog: boolean;
};

// The same edit popup as Day and Week, for a Plan block tapped on the Today card
export default function PlanEditor({
  settings,
  draft,
  onClose,
}: {
  settings: EditorSettings;
  draft: BlockDraft;
  onClose: () => void;
}) {
  return (
    <PlanBlockDialog
      draft={draft}
      days={[{ date: settings.today, label: settings.todayLabel }]}
      groups={settings.groups}
      timeZone={settings.timeZone}
      canPlan={settings.canPlan}
      canLog={settings.canLog}
      onClose={onClose}
    />
  );
}
