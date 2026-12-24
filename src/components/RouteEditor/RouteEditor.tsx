import { Fragment, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, GripVertical, MapPin, Pencil, Plus, Trash2, TriangleAlert, X } from 'lucide-react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useTripStore } from '@/store/tripStore';
import { useDraftStore } from '@/store/draftStore';
import { MAX_STOPS } from '@/store/types';
import type { CostEntry, Stop } from '@/store/types';
import { useDisclosure } from '@/store/disclosureStore';
import { getRouteWarnings, type RouteWarning } from '@/store/tripRoute';
import type { TFunction } from 'i18next';
import DisclosureRow from '@/components/DisclosureRow';
import DatePicker from '@/components/DatePicker/DatePicker';
import Modal from '@/components/Modal';
import ToolStatus from '@/components/ToolStatus';
import { formatDateOnly } from '@/i18n/format';
import StopIdentityFields from './StopIdentityFields';
import { buildRoutePreview } from './routePreview';

const DRAFT_KEY = 'route-stop';
const ADD_DRAFT_KEY = 'route-stop-new';
const NO_COSTS: CostEntry[] = [];
const NO_STOPS: Stop[] = [];

interface StopDraft {
  label: string;
  code: string;
  arriveDate: string;
  departDate: string;
}

const draftFromStop = (stop: Stop): StopDraft => ({
  label: stop.label,
  code: stop.code ?? '',
  arriveDate: stop.arriveDate ?? '',
  departDate: stop.departDate ?? '',
});

function countLinkedCosts(costs: CostEntry[], stopId: string): number {
  return costs.filter((cost) => {
    const location = cost.location;
    if (!location) return false;
    if (location.kind === 'stop') return location.stopId === stopId;
    if (location.kind === 'leg') return location.fromStopId === stopId || location.toStopId === stopId;
    return false;
  }).length;
}

const stopName = (stop: Stop) => (stop.code ? `${stop.label} (${stop.code})` : stop.label);

const formatStopDate = (value: string) => formatDateOnly(value, { dateStyle: 'medium' });

interface SortableStopProps {
  stop: Stop;
  editing: boolean;
  draft: StopDraft;
  onDraftChange: (draft: StopDraft) => void;
  editDisabled: boolean;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

function SortableStop({ stop, editing, draft, onDraftChange, editDisabled, onEdit, onSave, onCancel, onDelete }: SortableStopProps) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: stop.id });
  const name = stopName(stop);
  const arrive = stop.arriveDate ? formatStopDate(stop.arriveDate) : '';
  const depart = stop.departDate ? formatStopDate(stop.departDate) : '';
  const dates = arrive && depart ? `${arrive} – ${depart}` : arrive || depart;

  return (
    <li
      ref={setNodeRef}
      className={`route-stop${editing ? ' route-stop-editing' : ''}`}
      style={{ opacity: isDragging ? 0.5 : 1, transform: CSS.Translate.toString(transform), transition }}
    >
      <div className="route-stop-row">
        <button type="button" className="route-icon-btn route-grip" {...attributes} {...listeners} aria-label={t('reorderStop', { name })}>
          <GripVertical size={16} aria-hidden="true" />
        </button>
        <div className="route-stop-summary">
          <bdi dir="auto" className="route-stop-label">{stop.label}</bdi>
          {stop.code && <span className="route-stop-code">{stop.code}</span>}
          {dates && <span className="route-stop-dates">{dates}</span>}
        </div>
        <button type="button" className="route-icon-btn" onClick={onEdit} disabled={editDisabled} aria-label={t('editStop', { name })} aria-expanded={editing}>
          <Pencil size={14} aria-hidden="true" />
        </button>
        <button type="button" className="route-icon-btn route-icon-danger" onClick={onDelete} aria-label={t('deleteStop', { name })}>
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>
      {editing && (
        <div className="route-stop-edit">
          <StopIdentityFields
            idPrefix={`route-edit-${stop.id}`}
            label={draft.label}
            code={draft.code}
            onChange={(next) => onDraftChange({ ...draft, ...next })}
            onSubmit={onSave}
            autoFocus
          />
          <div className="route-date-fields">
            <DatePicker id={`route-arrive-${stop.id}`} label={t('stopArrive')} value={draft.arriveDate} onChange={(value) => onDraftChange({ ...draft, arriveDate: value })} />
            <DatePicker id={`route-depart-${stop.id}`} label={t('stopDepart')} value={draft.departDate} onChange={(value) => onDraftChange({ ...draft, departDate: value })} />
          </div>
          <div className="route-edit-actions">
            <button type="button" className="btn-add" onClick={onCancel}><X size={12} aria-hidden="true" /> {t('cancel')}</button>
            <button type="button" className="btn-add" onClick={onSave} disabled={!draft.label.trim()}><Check size={12} aria-hidden="true" /> {t('stopDone')}</button>
          </div>
        </div>
      )}
    </li>
  );
}

function warningText(warning: RouteWarning, stops: Stop[], t: TFunction): string {
  const nameOf = (id: string) => {
    const stop = stops.find((candidate) => candidate.id === id);
    return stop ? stopName(stop) : '';
  };
  switch (warning.type) {
    case 'outside-trip-dates':
      return t('routeWarningOutside', { name: nameOf(warning.stopId) });
    case 'arrive-after-depart':
      return t('routeWarningArriveAfterDepart', { name: nameOf(warning.stopId) });
    case 'overlap':
      return t('routeWarningOverlap', { from: nameOf(warning.fromStopId), to: nameOf(warning.toStopId) });
    case 'gap':
      return t('routeWarningGap', { from: nameOf(warning.fromStopId), to: nameOf(warning.toStopId) });
  }
}

export default function RouteEditor() {
  const { t } = useTranslation();
  const stops = useTripStore((s) => s.stops) ?? NO_STOPS;
  const costs = useTripStore((s) => s.costs) ?? NO_COSTS;
  const tripStart = useTripStore((s) => s.tripStartDate);
  const tripEnd = useTripStore((s) => s.tripEndDate);
  const identityRevision = useTripStore((s) => s.tripIdentityRevision);
  const addStop = useTripStore((s) => s.addStop);
  const updateStop = useTripStore((s) => s.updateStop);
  const removeStop = useTripStore((s) => s.removeStop);
  const reorderStops = useTripStore((s) => s.reorderStops);
  const setTripDates = useTripStore((s) => s.setTripDates);
  const setDraftDirty = useDraftStore((s) => s.setDraft);

  const [open, setOpen] = useDisclosure('route', stops.length > 0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<StopDraft>({ label: '', code: '', arriveDate: '', departDate: '' });
  const [newStop, setNewStop] = useState({ label: '', code: '' });
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const stopEditing = () => {
    setEditingId(null);
    setDraftDirty(DRAFT_KEY, false);
  };

  const editingStop = editingId ? stops.find((stop) => stop.id === editingId) : undefined;
  const savedDraft = editingStop ? draftFromStop(editingStop) : undefined;
  const editDirty = !!savedDraft && (
    savedDraft.label !== draft.label || savedDraft.code !== draft.code ||
    savedDraft.arriveDate !== draft.arriveDate || savedDraft.departDate !== draft.departDate
  );
  const addDirty = newStop.label !== '' || newStop.code !== '';

  useEffect(() => setDraftDirty(DRAFT_KEY, editDirty), [editDirty, setDraftDirty]);
  useEffect(() => setDraftDirty(ADD_DRAFT_KEY, addDirty), [addDirty, setDraftDirty]);
  useEffect(() => () => {
    setDraftDirty(DRAFT_KEY, false);
    setDraftDirty(ADD_DRAFT_KEY, false);
  }, [setDraftDirty]);
  useEffect(() => {
    setEditingId(null);
    setDeletingId(null);
    setNewStop({ label: '', code: '' });
    setDraftDirty(DRAFT_KEY, false);
    setDraftDirty(ADD_DRAFT_KEY, false);
  }, [identityRevision, setDraftDirty]);
  // A stop being edited or deleted can vanish (undo, load); drop the stale UI state.
  useEffect(() => {
    if (editingId && !stops.some((stop) => stop.id === editingId)) stopEditing();
    if (deletingId && !stops.some((stop) => stop.id === deletingId)) setDeletingId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run only when stops change; stopEditing is recreated every render.
  }, [stops]);

  const warnings = useMemo(() => getRouteWarnings(stops, tripStart, tripEnd), [stops, tripStart, tripEnd]);
  const routeDates = useMemo(() => {
    const dates = stops.flatMap((stop) => [stop.arriveDate, stop.departDate]).filter((date): date is string => !!date).sort();
    return dates.length ? { start: dates[0]!, end: dates[dates.length - 1]! } : null;
  }, [stops]);

  const atLimit = stops.length >= MAX_STOPS;

  const handleAdd = () => {
    if (atLimit || !newStop.label.trim()) return;
    if (addStop({ label: newStop.label, ...(newStop.code.trim() ? { code: newStop.code } : {}) })) {
      setNewStop({ label: '', code: '' });
    }
  };

  const handleEdit = (stop: Stop) => {
    // A dirty draft must be resolved with Done/Cancel; never silently replace or discard it.
    if (editDirty) return;
    if (editingId === stop.id) {
      stopEditing();
      return;
    }
    setEditingId(stop.id);
    setDraft(draftFromStop(stop));
  };

  const handleSave = () => {
    if (!editingId || !draft.label.trim()) return;
    updateStop(editingId, {
      label: draft.label,
      code: draft.code.trim() || undefined,
      arriveDate: draft.arriveDate || undefined,
      departDate: draft.departDate || undefined,
    });
    stopEditing();
  };

  const handleDelete = (stop: Stop) => {
    if (countLinkedCosts(costs, stop.id) > 0) {
      setDeletingId(stop.id);
      return;
    }
    removeStop(stop.id);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const oldIndex = stops.findIndex((stop) => stop.id === String(active.id));
    const newIndex = stops.findIndex((stop) => stop.id === String(over.id));
    if (oldIndex === -1 || newIndex === -1) return;
    reorderStops(arrayMove(stops, oldIndex, newIndex).map((stop) => stop.id));
  };

  const deleting = stops.find((stop) => stop.id === deletingId);
  const showUseRouteDates = !tripStart && !tripEnd && !!routeDates;

  const preview = buildRoutePreview(stops);
  const badge = warnings.length > 0 ? (
    <span className="disclosure-badge"><TriangleAlert size={12} aria-hidden="true" /> {t('routeWarningCount', { count: warnings.length })}</span>
  ) : null;
  const summary = stops.length === 0 ? (
    <span className="disclosure-summary">{t('routeSummaryNone')}</span>
  ) : (
    <>
      <span className="disclosure-summary">
        {preview.map((item, index) => (
          <Fragment key={index}>
            {index > 0 && <span className="disclosure-sep" aria-hidden="true"> → </span>}
            {item === '…' ? item : <bdi dir="auto">{item}</bdi>}
          </Fragment>
        ))}
      </span>
      <span className="route-summary-count">· {t('routeStopCount', { count: stops.length })}</span>
    </>
  );
  const status = open ? badge ?? undefined : <>{summary}{badge}</>;

  return (
    <DisclosureRow title={t('tripRoute')} icon={MapPin} open={open} onOpenChange={setOpen} status={status}>
      <div className="route-editor-body">
        {stops.length === 0 ? (
          <p className="route-empty">{t('routeEmpty')}</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={stops.map((stop) => stop.id)} strategy={verticalListSortingStrategy}>
              <ol className="route-list">
                {stops.map((stop) => (
                  <SortableStop
                    key={stop.id}
                    stop={stop}
                    editing={editingId === stop.id}
                    draft={draft}
                    onDraftChange={setDraft}
                    editDisabled={editDirty}
                    onEdit={() => handleEdit(stop)}
                    onSave={handleSave}
                    onCancel={stopEditing}
                    onDelete={() => handleDelete(stop)}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        )}
        <div className="route-add">
          <StopIdentityFields idPrefix="route-new" label={newStop.label} code={newStop.code} onChange={setNewStop} onSubmit={handleAdd} />
          <button type="button" className="btn-add" onClick={handleAdd} disabled={atLimit || !newStop.label.trim()}>
            <Plus size={12} aria-hidden="true" /> {t('addStop')}
          </button>
        </div>
        {atLimit && <ToolStatus className="route-status">{t('stopLimitReached', { max: MAX_STOPS })}</ToolStatus>}
        {warnings.length > 0 && (
          <ul className="route-warnings">
            {warnings.map((warning, index) => (
              <li key={`${warning.type}-${index}`}><ToolStatus live={false} className="route-status">{warningText(warning, stops, t)}</ToolStatus></li>
            ))}
          </ul>
        )}
        {showUseRouteDates && routeDates && (
          <button type="button" className="btn-add route-use-dates" onClick={() => setTripDates(routeDates.start, routeDates.end)}>
            {t('useRouteDates')}
          </button>
        )}
        {deleting && (
          <Modal
            icon={Trash2}
            title={t('deleteStopTitle')}
            body={t('deleteStopBody', { name: stopName(deleting), count: countLinkedCosts(costs, deleting.id) })}
            confirmLabel={t('deleteStopConfirm')}
            onConfirm={() => {
              removeStop(deleting.id);
              setDeletingId(null);
            }}
            onCancel={() => setDeletingId(null)}
          />
        )}
      </div>
    </DisclosureRow>
  );
}
