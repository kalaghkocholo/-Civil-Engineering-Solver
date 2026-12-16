/**
 * Immutable schema-v2 document operations and in-memory revision history.
 *
 * These functions are intentionally UI-, storage- and solver-independent.
 * Callers provide IDs/timestamps so operations remain deterministic and testable.
 */
import {
  validateInputWorkspaceDocumentV2,
  type InputCanvasGroupV2,
  type InputGroupMembershipV2,
  type InputProvenanceRecordV2,
  type InputSourceRegionV2,
  type InputSpatialRelationshipV2,
  type InputWorkspaceDocumentV2,
} from "./schema-v2";

export const INPUT_WORKSPACE_V2_HISTORY_LIMIT = 40;

export type InputWorkspaceV2OperationOptions = {
  revisionId: string;
  updatedAt: string;
};

export type InputWorkspaceV2Operation =
  | { type: "set-z-order"; itemIds: string[] }
  | { type: "create-group"; group: InputCanvasGroupV2; memberships: InputGroupMembershipV2[] }
  | { type: "rename-group"; groupId: string; label: string }
  | { type: "delete-group"; groupId: string }
  | { type: "add-group-membership"; membership: InputGroupMembershipV2 }
  | { type: "add-group-memberships"; groupId: string; memberships: InputGroupMembershipV2[] }
  | { type: "remove-group-membership"; membershipId: string }
  | { type: "add-source-region"; region: InputSourceRegionV2 }
  | { type: "update-source-region"; region: InputSourceRegionV2 }
  | { type: "remove-source-region"; regionId: string }
  | { type: "add-spatial-relationship"; relationship: InputSpatialRelationshipV2 }
  | { type: "remove-spatial-relationship"; relationshipId: string }
  | { type: "add-provenance"; record: InputProvenanceRecordV2 }
  | { type: "remove-provenance"; provenanceId: string };

export type InputWorkspaceV2History = {
  past: InputWorkspaceDocumentV2[];
  present: InputWorkspaceDocumentV2;
  future: InputWorkspaceDocumentV2[];
};

const isValidTimestamp = (value: string): boolean =>
  value.trim().length > 0 && Number.isFinite(Date.parse(value));

function assertOperationOptions(
  document: InputWorkspaceDocumentV2,
  options: InputWorkspaceV2OperationOptions,
): void {
  if (!options.revisionId.trim() || options.revisionId === document.revision.id) {
    throw new Error("A document operation requires a new, non-empty revision ID.");
  }
  if (!isValidTimestamp(options.updatedAt)) {
    throw new Error("A document operation requires a valid updatedAt timestamp.");
  }
}

function assertValidV2(document: InputWorkspaceDocumentV2): void {
  const errors = validateInputWorkspaceDocumentV2(document).filter(issue => issue.severity === "error");
  if (errors.length > 0) {
    throw new Error("Schema-v2 operation rejected: " + errors.map(issue => issue.code).join(", ") + ".");
  }
}

function endpointMatches(
  endpoint: { kind: string; id: string },
  kind: "group" | "source-region",
  id: string,
): boolean {
  return endpoint.kind === kind && endpoint.id === id;
}

/**
 * Applies one atomic immutable edit. Invalid intermediate/final states are
 * rejected; the input document and all of its nested arrays remain untouched.
 */
export function applyInputWorkspaceV2Operation(
  document: InputWorkspaceDocumentV2,
  operation: InputWorkspaceV2Operation,
  options: InputWorkspaceV2OperationOptions,
): InputWorkspaceDocumentV2 {
  assertValidV2(document);
  assertOperationOptions(document, options);

  let content: InputWorkspaceDocumentV2;
  switch (operation.type) {
    case "set-z-order":
      content = { ...document, zOrder: [...operation.itemIds] };
      break;

    case "create-group": {
      const label = operation.group.label?.trim();
      if (!label || label.length > 80) {
        throw new Error("A new canvas group requires a non-empty label of at most 80 characters.");
      }
      if (operation.memberships.length < 2) {
        throw new Error("A canvas group must be created with at least two item memberships.");
      }
      content = {
        ...document,
        groups: [...document.groups, { ...operation.group, label }],
        groupMemberships: [...document.groupMemberships, ...operation.memberships],
      };
      break;
    }

    case "rename-group": {
      const group = document.groups.find(item => item.id === operation.groupId);
      if (!group) throw new Error("Canvas group does not exist.");
      const label = operation.label.trim();
      if (!label || label.length > 80) {
        throw new Error("A group label must contain 1 to 80 non-whitespace characters.");
      }
      if (group.label === label) throw new Error("The group already has this label.");
      content = { ...document, groups: document.groups.map(item => item.id === operation.groupId ? { ...item, label } : item) };
      break;
    }

    case "delete-group": {
      if (!document.groups.some(group => group.id === operation.groupId)) {
        throw new Error("Canvas group does not exist.");
      }
      const isReferencedByRelationship = document.spatialRelationships.some(relationship =>
        endpointMatches(relationship.from, "group", operation.groupId)
        || endpointMatches(relationship.to, "group", operation.groupId));
      if (isReferencedByRelationship) {
        throw new Error("Cannot delete a group while spatial relationships refer to it.");
      }
      const isReferencedByProvenance = document.provenance.some(record =>
        endpointMatches(record.entity, "group", operation.groupId)
        || endpointMatches(record.source, "group", operation.groupId));
      if (isReferencedByProvenance) {
        throw new Error("Cannot delete a group while provenance records refer to it.");
      }
      content = {
        ...document,
        groups: document.groups.filter(group => group.id !== operation.groupId),
        groupMemberships: document.groupMemberships.filter(item => item.groupId !== operation.groupId),
      };
      break;
    }

    case "add-group-membership":
      content = {
        ...document,
        groupMemberships: [...document.groupMemberships, operation.membership],
      };
      break;

    case "add-group-memberships": {
      if (!document.groups.some(group => group.id === operation.groupId)) {
        throw new Error("Canvas group does not exist.");
      }
      if (operation.memberships.length === 0 || operation.memberships.some(item => item.groupId !== operation.groupId)) {
        throw new Error("Add-group-memberships requires one or more memberships for the selected group.");
      }
      content = { ...document, groupMemberships: [...document.groupMemberships, ...operation.memberships] };
      break;
    }

    case "remove-group-membership": {
      const membership = document.groupMemberships.find(item => item.id === operation.membershipId);
      if (!membership) throw new Error("Group membership does not exist.");
      const remainingInGroup = document.groupMemberships.filter(item =>
        item.groupId === membership.groupId && item.id !== membership.id).length;
      if (remainingInGroup < 2) {
        throw new Error("Removing this membership would leave a group with fewer than two items; delete the group explicitly instead.");
      }
      content = {
        ...document,
        groupMemberships: document.groupMemberships.filter(item => item.id !== operation.membershipId),
      };
      break;
    }

    case "add-source-region":
      content = { ...document, sourceRegions: [...document.sourceRegions, operation.region] };
      break;

    case "update-source-region":
      if (!document.sourceRegions.some(region => region.id === operation.region.id)) {
        throw new Error("Source region does not exist.");
      }
      content = {
        ...document,
        sourceRegions: document.sourceRegions.map(region =>
          region.id === operation.region.id ? operation.region : region),
      };
      break;

    case "remove-source-region": {
      if (!document.sourceRegions.some(region => region.id === operation.regionId)) {
        throw new Error("Source region does not exist.");
      }
      const isReferencedByRelationship = document.spatialRelationships.some(relationship =>
        endpointMatches(relationship.from, "source-region", operation.regionId)
        || endpointMatches(relationship.to, "source-region", operation.regionId));
      if (isReferencedByRelationship) {
        throw new Error("Cannot delete a source region while spatial relationships refer to it.");
      }
      const isReferencedByProvenance = document.provenance.some(record =>
        endpointMatches(record.entity, "source-region", operation.regionId)
        || endpointMatches(record.source, "source-region", operation.regionId));
      if (isReferencedByProvenance) {
        throw new Error("Cannot delete a source region while provenance records refer to it.");
      }
      content = {
        ...document,
        sourceRegions: document.sourceRegions.filter(region => region.id !== operation.regionId),
      };
      break;
    }

    case "add-spatial-relationship":
      content = {
        ...document,
        spatialRelationships: [...document.spatialRelationships, operation.relationship],
      };
      break;

    case "remove-spatial-relationship":
      content = {
        ...document,
        spatialRelationships: document.spatialRelationships.filter(item => item.id !== operation.relationshipId),
      };
      break;

    case "add-provenance":
      content = { ...document, provenance: [...document.provenance, operation.record] };
      break;

    case "remove-provenance":
      content = {
        ...document,
        provenance: document.provenance.filter(item => item.id !== operation.provenanceId),
      };
      break;
  }

  const next: InputWorkspaceDocumentV2 = {
    ...content,
    metadata: { ...content.metadata, updatedAt: options.updatedAt },
    revision: {
      id: options.revisionId,
      number: document.revision.number + 1,
      parentRevisionId: document.revision.id,
    },
  };
  assertValidV2(next);
  return next;
}

export function createInputWorkspaceV2History(
  document: InputWorkspaceDocumentV2,
): InputWorkspaceV2History {
  assertValidV2(document);
  return { past: [], present: document, future: [] };
}

export function commitInputWorkspaceV2History(
  history: InputWorkspaceV2History,
  next: InputWorkspaceDocumentV2,
): InputWorkspaceV2History {
  assertValidV2(history.present);
  assertValidV2(next);
  if (next.revision.parentRevisionId !== history.present.revision.id
    || next.revision.number !== history.present.revision.number + 1) {
    throw new Error("Committed document must be the next revision of the current history state.");
  }
  return {
    past: [...history.past, history.present].slice(-INPUT_WORKSPACE_V2_HISTORY_LIMIT),
    present: next,
    future: [],
  };
}

function restoreAsNewRevision(
  current: InputWorkspaceDocumentV2,
  target: InputWorkspaceDocumentV2,
  options: InputWorkspaceV2OperationOptions,
): InputWorkspaceDocumentV2 {
  assertOperationOptions(current, options);
  const restored: InputWorkspaceDocumentV2 = {
    ...target,
    metadata: { ...target.metadata, updatedAt: options.updatedAt },
    revision: {
      id: options.revisionId,
      number: current.revision.number + 1,
      parentRevisionId: current.revision.id,
    },
  };
  assertValidV2(restored);
  return restored;
}

export function undoInputWorkspaceV2History(
  history: InputWorkspaceV2History,
  options: InputWorkspaceV2OperationOptions,
): InputWorkspaceV2History {
  if (history.past.length === 0) return history;
  const target = history.past[history.past.length - 1];
  const present = restoreAsNewRevision(history.present, target, options);
  return {
    past: history.past.slice(0, -1),
    present,
    future: [history.present, ...history.future],
  };
}

export function redoInputWorkspaceV2History(
  history: InputWorkspaceV2History,
  options: InputWorkspaceV2OperationOptions,
): InputWorkspaceV2History {
  if (history.future.length === 0) return history;
  const target = history.future[0];
  const present = restoreAsNewRevision(history.present, target, options);
  return {
    past: [...history.past, history.present].slice(-INPUT_WORKSPACE_V2_HISTORY_LIMIT),
    present,
    future: history.future.slice(1),
  };
}
