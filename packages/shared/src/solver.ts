import { analyzeTimetable } from './clash.js';
import type {
  AdjustmentChange,
  AdjustmentPlan,
  AdjustmentSuggestionResult,
  CatalogueCourse,
  CatalogueSection,
  ComponentType,
  CourseReplacementPlan,
  CourseReplacementResult,
  FriendPresenceCount,
  TimetableSelectionItem,
} from './types.js';

const DISCLAIMER =
  'Timetable-compatible alternatives only. Coursekit does not access live seat counts—verify availability on the BITS registration portal.';

interface SlotGroup {
  offeringId: number;
  courseCode: string;
  component: CatalogueSection['component'];
  originalSectionId: number;
  originalSectionCode: string;
  isUnavailable: boolean;
  isRegistered: boolean;
  candidates: CatalogueSection[];
}

function selectionsHaveClashes(
  selections: Pick<TimetableSelectionItem, 'offeringId' | 'sectionId'>[],
  catalogueMap: ReadonlyMap<number, CatalogueCourse>,
): boolean {
  const analysis = analyzeTimetable(selections, catalogueMap);
  return analysis.classClashes.length > 0 || analysis.examClashes.length > 0;
}

/**
 * Finds clash-free timetable adjustments when one or more planned sections are unavailable.
 *
 * Guarantees:
 * - Never removes or changes any section with `isRegistered === true` (unless it itself was marked unavailable,
 *   which we explicitly disallow / preserve).
 * - Minimizes the number of changes required to the existing timetable.
 * - If nothing is registered yet, allows broader swaps across all planned sections while still minimizing disruption.
 */
export function suggestRegistrationAdjustments(params: {
  currentSelections: TimetableSelectionItem[];
  unavailableSectionIds: number[];
  catalogueByOfferingId: ReadonlyMap<number, CatalogueCourse>;
  maxPlans?: number;
}): AdjustmentSuggestionResult {
  const { currentSelections, unavailableSectionIds, catalogueByOfferingId, maxPlans = 5 } = params;
  const unavailableSet = new Set(unavailableSectionIds);

  const hasAnyRegistered = currentSelections.some((s) => s.isRegistered);

  // Registered sections cannot be dropped or swapped unless explicitly unlocked by student
  const registeredUnavailable = currentSelections.filter(
    (s) => s.isRegistered && unavailableSet.has(s.sectionId),
  );
  if (registeredUnavailable.length > 0) {
    return {
      canPreserveAllRegistered: false,
      hasAnyRegistered,
      plans: [],
      message:
        'One or more unavailable sections are currently marked as registered. Unmark them first if you need to replace them.',
    };
  }

  const fixedSelections = currentSelections.filter((s) => s.isRegistered);
  const mutableSelections = currentSelections.filter((s) => !s.isRegistered);

  if (mutableSelections.length === 0 || unavailableSet.size === 0) {
    return {
      canPreserveAllRegistered: true,
      hasAnyRegistered,
      plans: [],
      message: 'Select at least one planned (unregistered) section as unavailable to find alternatives.',
    };
  }

  const groups: SlotGroup[] = [];
  for (const sel of mutableSelections) {
    const course = catalogueByOfferingId.get(sel.offeringId);
    if (!course) continue;
    const orig = course.sections.find((s) => s.id === sel.sectionId);
    if (!orig) continue;

    const isUnavail = unavailableSet.has(sel.sectionId);
    const sameComponentSections = course.sections.filter(
      (s) => s.component === orig.component && !unavailableSet.has(s.id),
    );

    if (isUnavail && sameComponentSections.length === 0) {
      return {
        canPreserveAllRegistered: true,
        hasAnyRegistered,
        plans: [],
        message: `No other ${orig.component} sections exist for ${course.code} in the catalogue.`,
      };
    }

    // Order candidates: original first (if available), then remaining sections sorted by code
    const candidates = sameComponentSections.sort((a, b) => {
      if (a.id === orig.id) return -1;
      if (b.id === orig.id) return 1;
      return a.sectionCode.localeCompare(b.sectionCode);
    });

    groups.push({
      offeringId: course.offeringId,
      courseCode: course.code,
      component: orig.component,
      originalSectionId: orig.id,
      originalSectionCode: orig.sectionCode,
      isUnavailable: isUnavail,
      isRegistered: false,
      candidates,
    });
  }

  // Sort groups so unavailable ones are decided first, then fewest-candidate ones
  const orderedGroups = [...groups].sort((a, b) => {
    if (a.isUnavailable !== b.isUnavailable) return a.isUnavailable ? -1 : 1;
    return a.candidates.length - b.candidates.length;
  });

  const unavailableCount = orderedGroups.filter((g) => g.isUnavailable).length;
  const maxExtraChanges = hasAnyRegistered
    ? Math.min(3, orderedGroups.length - unavailableCount)
    : Math.min(5, orderedGroups.length - unavailableCount);

  const collectedPlans: AdjustmentPlan[] = [];
  const seenSignatures = new Set<string>();

  // Iterative deepening on number of extra changes beyond the mandatory unavailable swaps
  for (let extraBudget = 0; extraBudget <= maxExtraChanges; extraBudget++) {
    if (collectedPlans.length >= maxPlans) break;

    const dfs = (
      idx: number,
      remainingExtra: number,
      chosen: { group: SlotGroup; section: CatalogueSection }[],
    ) => {
      if (collectedPlans.length >= maxPlans) return;

      if (idx === orderedGroups.length) {
        if (remainingExtra !== 0) return; // exact budget level to keep iterative deepening minimal
        const candidateSelections: TimetableSelectionItem[] = [
          ...fixedSelections,
          ...chosen.map((c) => ({
            offeringId: c.group.offeringId,
            sectionId: c.section.id,
            isRegistered: false,
            registeredAt: null,
          })),
        ];

        if (selectionsHaveClashes(candidateSelections, catalogueByOfferingId)) {
          return;
        }

        const changes: AdjustmentChange[] = chosen
          .filter((c) => c.section.id !== c.group.originalSectionId)
          .map((c) => ({
            offeringId: c.group.offeringId,
            courseCode: c.group.courseCode,
            component: c.group.component,
            fromSectionId: c.group.originalSectionId,
            fromSectionCode: c.group.originalSectionCode,
            toSectionId: c.section.id,
            toSectionCode: c.section.sectionCode,
          }));

        const sig = changes
          .map((ch) => `${ch.offeringId}:${ch.fromSectionId}->${ch.toSectionId}`)
          .sort()
          .join('|');
        if (seenSignatures.has(sig)) return;
        seenSignatures.add(sig);

        collectedPlans.push({
          id: `plan-${collectedPlans.length + 1}`,
          changes,
          totalChanges: changes.length,
          preservedRegisteredCount: fixedSelections.length,
          resultingSelections: candidateSelections,
          disclaimer: DISCLAIMER,
        });
        return;
      }

      const group = orderedGroups[idx];

      // Option A: Keep original section (only if NOT unavailable)
      if (!group.isUnavailable) {
        const origSec = group.candidates.find((c) => c.id === group.originalSectionId);
        if (origSec) {
          const partial = [
            ...fixedSelections,
            ...chosen.map((c) => ({ offeringId: c.group.offeringId, sectionId: c.section.id })),
            { offeringId: group.offeringId, sectionId: origSec.id },
          ];
          if (!selectionsHaveClashes(partial, catalogueByOfferingId)) {
            chosen.push({ group, section: origSec });
            dfs(idx + 1, remainingExtra, chosen);
            chosen.pop();
          }
        }
      }

      // Option B: Swap to a different section
      const extraCost = group.isUnavailable ? 0 : 1;
      if (remainingExtra >= extraCost) {
        for (const cand of group.candidates) {
          if (cand.id === group.originalSectionId) continue;
          if (collectedPlans.length >= maxPlans) return;

          const partial = [
            ...fixedSelections,
            ...chosen.map((c) => ({ offeringId: c.group.offeringId, sectionId: c.section.id })),
            { offeringId: group.offeringId, sectionId: cand.id },
          ];
          if (!selectionsHaveClashes(partial, catalogueByOfferingId)) {
            chosen.push({ group, section: cand });
            dfs(idx + 1, remainingExtra - extraCost, chosen);
            chosen.pop();
          }
        }
      }
    };

    dfs(0, extraBudget, []);
  }

  if (collectedPlans.length === 0) {
    return {
      canPreserveAllRegistered: true,
      hasAnyRegistered,
      plans: [],
      message: hasAnyRegistered
        ? 'No clash-free replacement plan exists while preserving all currently registered sections. Consider swapping or dropping an unregistered section manually.'
        : 'No clash-free replacement plan found for the current set of courses.',
    };
  }

  return {
    canPreserveAllRegistered: true,
    hasAnyRegistered,
    plans: collectedPlans,
    message: `Found ${collectedPlans.length} clash-free replacement ${collectedPlans.length === 1 ? 'option' : 'options'} sorted by minimal changes.`,
  };
}

/**
 * When a student marks an entire course as unavailable during registration,
 * searches compatible replacement courses from:
 * 1) Their ordered Extra Courses list
 * 2) Courses that their authorized friends are enrolled in
 *
 * Strictly preserves all confirmed registered sections on remaining courses and ranks
 * clash-free combinations prioritizing extras and friend/mutual presence.
 */
export function suggestCourseReplacements(params: {
  currentSelections: TimetableSelectionItem[];
  unavailableOfferingId: number;
  extraOfferingIds: number[];
  friendPresenceByOffering: Record<number, FriendPresenceCount>;
  friendPresenceBySection: Record<number, FriendPresenceCount>;
  catalogueByOfferingId: ReadonlyMap<number, CatalogueCourse>;
  maxPlans?: number;
}): CourseReplacementResult {
  const {
    currentSelections,
    unavailableOfferingId,
    extraOfferingIds,
    friendPresenceByOffering,
    friendPresenceBySection,
    catalogueByOfferingId,
    maxPlans = 8,
  } = params;

  const unavailableCourse = catalogueByOfferingId.get(unavailableOfferingId);
  if (!unavailableCourse) {
    return {
      canPreserveAllRegistered: true,
      plans: [],
      message: 'Course not found in active semester catalogue.',
    };
  }

  const hasRegisteredInUnavailable = currentSelections.some(
    (s) => s.offeringId === unavailableOfferingId && s.isRegistered,
  );
  if (hasRegisteredInUnavailable) {
    return {
      canPreserveAllRegistered: false,
      plans: [],
      message: `${unavailableCourse.code} has confirmed registered sections. Unmark those sections first before replacing the entire course.`,
    };
  }

  const baseSelections = currentSelections.filter(
    (s) => s.offeringId !== unavailableOfferingId,
  );
  const existingOfferingIds = new Set(baseSelections.map((s) => s.offeringId));

  // Build ordered unique candidate replacement courses (extras + friends' courses)
  const extraPositionMap = new Map<number, number>();
  extraOfferingIds.forEach((oid, idx) => {
    if (!extraPositionMap.has(oid)) extraPositionMap.set(oid, idx + 1);
  });

  const candidateIds = new Set<number>();
  for (const oid of extraOfferingIds) {
    if (oid !== unavailableOfferingId && !existingOfferingIds.has(oid)) {
      candidateIds.add(oid);
    }
  }
  for (const [oidStr, presence] of Object.entries(friendPresenceByOffering)) {
    const oid = Number(oidStr);
    if (
      presence.friendsCount > 0 &&
      oid !== unavailableOfferingId &&
      !existingOfferingIds.has(oid)
    ) {
      candidateIds.add(oid);
    }
  }

  if (candidateIds.size === 0) {
    return {
      canPreserveAllRegistered: true,
      plans: [],
      message:
        'No extra courses or friends’ courses are available to swap in. Add backup courses to Extra Courses in the Builder or follow classmates first.',
    };
  }

  interface ScoredCandidatePlan {
    score: number;
    plan: CourseReplacementPlan;
  }

  const scored: ScoredCandidatePlan[] = [];

  for (const candOfferingId of candidateIds) {
    const candCourse = catalogueByOfferingId.get(candOfferingId);
    if (!candCourse || candCourse.sections.length === 0) continue;

    const componentsPresent = (['lecture', 'tutorial', 'practical'] as ComponentType[]).filter(
      (comp) => candCourse.sections.some((s) => s.component === comp),
    );
    if (componentsPresent.length === 0) continue;

    const groups = componentsPresent.map((comp) => {
      const secs = candCourse.sections
        .filter((s) => s.component === comp)
        // Prefer sections with more friends/mutuals first
        .sort((a, b) => {
          const fa = friendPresenceBySection[a.id]?.friendsCount ?? 0;
          const fb = friendPresenceBySection[b.id]?.friendsCount ?? 0;
          if (fb !== fa) return fb - fa;
          const ma = friendPresenceBySection[a.id]?.mutualsCount ?? 0;
          const mb = friendPresenceBySection[b.id]?.mutualsCount ?? 0;
          if (mb !== ma) return mb - ma;
          return a.sectionCode.localeCompare(b.sectionCode);
        });
      return { comp, secs };
    });

    // Find up to 2 best clash-free section combinations for this replacement course
    const validCombosForCourse: { sections: CatalogueSection[]; sectionFriendScore: number }[] = [];

    const searchCombos = (idx: number, picked: CatalogueSection[]) => {
      if (validCombosForCourse.length >= 2) return;
      if (idx === groups.length) {
        const candidateSel: TimetableSelectionItem[] = [
          ...baseSelections,
          ...picked.map((sec) => ({
            offeringId: candCourse.offeringId,
            sectionId: sec.id,
            isRegistered: false,
            registeredAt: null,
          })),
        ];
        if (!selectionsHaveClashes(candidateSel, catalogueByOfferingId)) {
          const sectionFriendScore = picked.reduce((sum, sec) => {
            const p = friendPresenceBySection[sec.id];
            return sum + (p ? p.friendsCount * 10 + p.mutualsCount * 5 : 0);
          }, 0);
          validCombosForCourse.push({ sections: [...picked], sectionFriendScore });
        }
        return;
      }

      for (const sec of groups[idx].secs) {
        if (validCombosForCourse.length >= 2) return;
        const partial = [
          ...baseSelections,
          ...picked.map((p) => ({ offeringId: candCourse.offeringId, sectionId: p.id })),
          { offeringId: candCourse.offeringId, sectionId: sec.id },
        ];
        if (!selectionsHaveClashes(partial, catalogueByOfferingId)) {
          picked.push(sec);
          searchCombos(idx + 1, picked);
          picked.pop();
        }
      }
    };

    searchCombos(0, []);

    const extraPos = extraPositionMap.get(candOfferingId) ?? null;
    const coursePresence = friendPresenceByOffering[candOfferingId] ?? {
      friendsCount: 0,
      mutualsCount: 0,
      hints: [],
    };
    const source: CourseReplacementPlan['source'] =
      extraPos !== null && coursePresence.friendsCount > 0
        ? 'both'
        : extraPos !== null
          ? 'extra'
          : 'friends';

    for (const combo of validCombosForCourse) {
      const score =
        (extraPos !== null ? 1000 - extraPos * 10 : 0) +
        coursePresence.friendsCount * 40 +
        coursePresence.mutualsCount * 20 +
        combo.sectionFriendScore;

      scored.push({
        score,
        plan: {
          id: `course-swap-${candOfferingId}-${combo.sections.map((s) => s.id).join('-')}`,
          unavailableOfferingId,
          unavailableCourseCode: unavailableCourse.code,
          replacementOfferingId: candCourse.offeringId,
          replacementCourseCode: candCourse.code,
          replacementCourseTitle: candCourse.title,
          units: candCourse.units,
          source,
          extraPosition: extraPos,
          courseFriendsCount: coursePresence.friendsCount,
          courseMutualsCount: coursePresence.mutualsCount,
          chosenSections: combo.sections.map((sec) => {
            const sp = friendPresenceBySection[sec.id];
            return {
              sectionId: sec.id,
              sectionCode: sec.sectionCode,
              component: sec.component,
              friendsCount: sp?.friendsCount ?? 0,
              mutualsCount: sp?.mutualsCount ?? 0,
            };
          }),
          resultingSelections: [
            ...baseSelections,
            ...combo.sections.map((sec) => ({
              offeringId: candCourse.offeringId,
              sectionId: sec.id,
              isRegistered: false,
              registeredAt: null,
            })),
          ],
          disclaimer: DISCLAIMER,
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const plans = scored.slice(0, maxPlans).map((s) => s.plan);

  return {
    canPreserveAllRegistered: true,
    plans,
    message:
      plans.length > 0
        ? `Found ${plans.length} clash-free replacement ${plans.length === 1 ? 'course option' : 'course options'} from your Extra Courses and friends’ schedules.`
        : `None of your Extra Courses or friends’ courses fit without clashing against your remaining timetable.`,
  };
}
