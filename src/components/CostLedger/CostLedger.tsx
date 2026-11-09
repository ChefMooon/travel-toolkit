import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useTripStore } from '@/store/tripStore';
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
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import CostRow from '../CostRow';
import EditRow from '../EditRow';
import BulkActionBar from '../BulkActionBar';
import Modal from '../Modal';
import { Plus, Trash2 } from 'lucide-react';
import { getTripCurrencies, getDefaultCurrency, COST_ENTRY_TYPES, type CostLocation, type SplitType, type Stop, MAX_COST_ENTRIES } from '@/store/types';
import { sanitizeLocation } from '@/components/CostLocationPicker';
import { getStopLabels, isSameLocation, resolveCostLocation } from '@/store/tripRoute';
import { getSaveFailureCopy, useToastStore } from '@/store/toastStore';
import Select from '@/components/Select/Select';
import { LedgerMark, LedgerEmptyArt } from '@/components/SectionArt';
import { useTranslation } from 'react-i18next';
import '@/i18n';

const NO_STOPS: Stop[] = [];

const FILTER_ALL = 'all';
const FILTER_UNASSIGNED = 'unassigned';
const FILTER_TRIP = 'trip';
const FILTER_TRAVEL = 'travel';
const FILTER_UNTYPED = 'none';
const STOP_PREFIX = 'stop:';

export default function CostLedger() {
  const { t } = useTranslation();
  const rawCosts = useTripStore((s) => s.costs);
  const costs = useMemo(() => [...rawCosts].sort((a, b) => a.sortOrder - b.sortOrder), [rawCosts]);
  const addCost = useTripStore((s) => s.addCost);
  const duplicateCost = useTripStore((s) => s.duplicateCost);
  const editCost = useTripStore((s) => s.editCost);
  const deleteCost = useTripStore((s) => s.deleteCost);
  const deleteCosts = useTripStore((s) => s.deleteCosts);
  const reorderCosts = useTripStore((s) => s.reorderCosts);
  const bulkSetCurrency = useTripStore((s) => s.bulkSetCurrency);
  const bulkSetLocation = useTripStore((s) => s.bulkSetLocation);
  const region = useTripStore((s) => s.region);
  const targetCurrency = useTripStore((s) => s.targetCurrency);
  const extraCurrencies = useTripStore((s) => s.extraCurrencies);
  const stops = useTripStore((s) => s.stops) ?? NO_STOPS;
  const tripId = useTripStore((s) => s.tripId);
  const tripIdentityRevision = useTripStore((s) => s.tripIdentityRevision);
  const pushToast = useToastStore((s) => s.pushToast);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [bulkCurrency, setBulkCurrency] = useState('EUR');
  const [defaultEntryCurrency, setDefaultEntryCurrency] = useState(() => getDefaultCurrency(region));
  // Session-only, like the default currency: the location new costs start with.
  // Filters are view-only local state; an active filter shows a subset, so dragging is disabled.
  const [locationFilter, setLocationFilter] = useState(FILTER_ALL);
  const [typeFilter, setTypeFilter] = useState(FILTER_ALL);
  const [lastLocation, setLastLocation] = useState<CostLocation | undefined>(undefined);
  const identityKey = `${tripId}:${tripIdentityRevision}`;
  const locationIdentityKey = useRef(identityKey);
  const filterIdentityKey = useRef(identityKey);
  const previousIdentityKey = useRef(identityKey);
  const previousRegion = useRef(region);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // A stop filter whose stop was deleted falls back to All.
  const effectiveLocationFilter =
    locationFilter.startsWith(STOP_PREFIX) && !stops.some((stop) => stop.id === locationFilter.slice(STOP_PREFIX.length))
      ? FILTER_ALL
      : locationFilter;
  const isFiltered = effectiveLocationFilter !== FILTER_ALL || typeFilter !== FILTER_ALL;

  const visibleCosts = useMemo(() => {
    if (!isFiltered) return costs;
    return costs.filter((cost) => {
      if (typeFilter === FILTER_UNTYPED) {
        if (cost.type && COST_ENTRY_TYPES.some((entry) => entry.id === cost.type)) return false;
      } else if (typeFilter !== FILTER_ALL && cost.type !== typeFilter) {
        return false;
      }
      if (effectiveLocationFilter === FILTER_ALL) return true;
      const resolved = resolveCostLocation(cost, stops);
      if (effectiveLocationFilter === FILTER_UNASSIGNED) return resolved.kind === 'unassigned';
      if (effectiveLocationFilter === FILTER_TRIP) return resolved.kind === 'trip';
      if (effectiveLocationFilter === FILTER_TRAVEL) return resolved.kind === 'leg';
      return resolved.kind === 'stop' && resolved.stop.id === effectiveLocationFilter.slice(STOP_PREFIX.length);
    });
  }, [costs, stops, isFiltered, effectiveLocationFilter, typeFilter]);

  const costIds = useMemo(() => costs.map((c) => c.id), [costs]);
  const visibleIds = useMemo(() => visibleCosts.map((c) => c.id), [visibleCosts]);
  // Bulk actions only ever touch selected costs that are currently visible.
  const activeSelectedIds = useMemo(() => {
    const visible = new Set(visibleIds);
    return [...selectedIds].filter((id) => visible.has(id));
  }, [selectedIds, visibleIds]);

  const stopLabels = useMemo(() => getStopLabels(stops), [stops]);
  const locationFilterOptions = useMemo(() => {
    const options = [
      { value: FILTER_ALL, label: t('filterAllLocations') },
      { value: FILTER_UNASSIGNED, label: t('whereUnassigned') },
      { value: FILTER_TRIP, label: t('whereWholeTrip') },
      ...stops.map((stop) => ({ value: `${STOP_PREFIX}${stop.id}`, label: stopLabels.get(stop.id) ?? stop.label })),
    ];
    if (stops.length >= 2) options.push({ value: FILTER_TRAVEL, label: t('filterTravel') });
    return options;
  }, [stops, stopLabels, t]);
  const typeFilterOptions = useMemo(
    () => [
      { value: FILTER_ALL, label: t('filterAllTypes') },
      ...COST_ENTRY_TYPES.map((entry) => ({ value: entry.id, label: t(`costType_${entry.id}`, { defaultValue: entry.type_name }) })),
      { value: FILTER_UNTYPED, label: t('filterUntyped') },
    ],
    [t]
  );

  // A selected cost that leaves the visible set (filtered out by an edit, undo, ...) is deselected,
  // so it can't rejoin a later bulk action unseen. Keeps the same Set when nothing is pruned.
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const visible = new Set(visibleIds);
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [visibleIds]);

  const handleLocationFilterChange = useCallback((value: string) => {
    setLocationFilter(value);
    setSelectedIds(new Set());
  }, []);
  const handleTypeFilterChange = useCallback((value: string) => {
    setTypeFilter(value);
    setSelectedIds(new Set());
  }, []);
  const handleClearFilters = useCallback(() => {
    setLocationFilter(FILTER_ALL);
    setTypeFilter(FILTER_ALL);
    setSelectedIds(new Set());
  }, []);

  // Reset filters when a different trip is loaded, and drop a stop filter whose stop is gone.
  useEffect(() => {
    if (filterIdentityKey.current === identityKey) return;
    filterIdentityKey.current = identityKey;
    setLocationFilter(FILTER_ALL);
    setTypeFilter(FILTER_ALL);
    setSelectedIds(new Set());
  }, [identityKey]);
  useEffect(() => {
    if (effectiveLocationFilter !== locationFilter) {
      setLocationFilter(FILTER_ALL);
      setSelectedIds(new Set());
    }
  }, [effectiveLocationFilter, locationFilter]);
  const tripCurrencies = useMemo(
    () => getTripCurrencies({ region, extraCurrencies, costs, targetCurrency }),
    [region, extraCurrencies, costs, targetCurrency]
  );

  useEffect(() => {
    const defaultCurrency = getDefaultCurrency(region);
    if (!defaultCurrency) return;

    if (previousIdentityKey.current !== identityKey || previousRegion.current !== region) {
      previousIdentityKey.current = identityKey;
      previousRegion.current = region;
      setDefaultEntryCurrency(defaultCurrency);
    } else if (!tripCurrencies.includes(defaultEntryCurrency)) {
      setDefaultEntryCurrency(defaultCurrency);
    }

    if (!tripCurrencies.includes(bulkCurrency)) {
      setBulkCurrency(defaultCurrency);
    }
  }, [tripCurrencies, bulkCurrency, defaultEntryCurrency, identityKey, region]);

  useEffect(() => {
    if (locationIdentityKey.current === identityKey) return;
    locationIdentityKey.current = identityKey;
    setLastLocation(undefined);
  }, [identityKey]);

  // Ignored when its stops no longer exist.
  const defaultLocation = useMemo(() => sanitizeLocation(lastLocation, stops), [lastLocation, stops]);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      // reorderCosts drops ids it is not given, so never reorder a filtered (partial) list.
      if (isFiltered) return;
      const { active, over } = event;
      if (over && active.id !== over.id) {
        const oldIndex = costIds.indexOf(String(active.id));
        const newIndex = costIds.indexOf(String(over.id));
        const newOrder = [...costIds];
        newOrder.splice(oldIndex, 1);
        newOrder.splice(newIndex, 0, String(active.id));
        reorderCosts(newOrder);
      }
    },
    [costIds, reorderCosts, isFiltered]
  );

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleBulkApply = useCallback(
    (currency: string) => {
      bulkSetCurrency(activeSelectedIds, currency);
      setSelectedIds(new Set());
    },
    [activeSelectedIds, bulkSetCurrency]
  );

  const handleBulkApplyLocation = useCallback(
    (location: CostLocation | undefined) => {
      if (activeSelectedIds.length === 0) return;
      bulkSetLocation(activeSelectedIds, location);
      setLastLocation(location);
      setSelectedIds(new Set());
    },
    [activeSelectedIds, bulkSetLocation]
  );

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const handleOpenBulkDelete = useCallback(() => {
    if (activeSelectedIds.length === 0) return;
    setDeletingId(null);
    setIsBulkDeleteOpen(true);
  }, [activeSelectedIds]);

  const handleConfirmBulkDelete = useCallback(() => {
    const idsToDelete = activeSelectedIds;
    if (idsToDelete.length === 0) {
      setIsBulkDeleteOpen(false);
      return;
    }

    deleteCosts(idsToDelete);
    setIsBulkDeleteOpen(false);
    setSelectedIds(new Set());

    if (editingId && idsToDelete.includes(editingId)) {
      setEditingId(null);
    }

    if (deletingId && idsToDelete.includes(deletingId)) {
      setDeletingId(null);
    }
  }, [deleteCosts, deletingId, editingId, activeSelectedIds]);

  const handleAddSave = useCallback(
    (data: {
      name: string;
      currency: string;
      value: number;
      markupOverride: number | null;
      splitType: SplitType;
      assignedCoupleIds: string[];
      type: string | null;
      location?: CostLocation;
      date?: string;
    }) => {
      try {
        addCost(data);
        setLastLocation(data.location);
        setIsAdding(false);
      } catch (error) {
        const toast = getSaveFailureCopy(error, 'new');
        pushToast(toast);
      }
    },
    [addCost, pushToast]
  );

  const handleDuplicate = useCallback(
    (id: string) => {
      try {
        duplicateCost(id);
      } catch (error) {
        const toast = getSaveFailureCopy(error, 'new');
        pushToast(toast);
      }
    },
    [duplicateCost, pushToast]
  );

  const handleEditSave = useCallback(
    (data: {
      name: string;
      currency: string;
      value: number;
      markupOverride: number | null;
      splitType: SplitType;
      assignedCoupleIds: string[];
      type: string | null;
      location?: CostLocation;
      date?: string;
    }) => {
      if (editingId) {
        try {
          // Explicit undefined removes the location/date key (an omitted key would leave the old value).
          const previous = costs.find((cost) => cost.id === editingId);
          editCost(editingId, { ...data, location: data.location, date: data.date });
          // Only a deliberate location change updates the default; renaming a cost must not.
          if (!isSameLocation(previous?.location, data.location)) setLastLocation(data.location);
          setEditingId(null);
        } catch (error) {
          const toast = getSaveFailureCopy(error, 'edit');
          pushToast(toast);
        }
      }
    },
    [editingId, editCost, pushToast, costs]
  );

  const costToDelete = costs.find((c) => c.id === deletingId);

  return (
    <>
      <div className="card cost-ledger-card" style={{ marginTop: 16 }}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <LedgerMark className="section-heading-mark" />
            <h2 id="cost-ledger-heading" className="card-title">{t('costLedger')}</h2>
            <span aria-hidden="true" style={{ color: 'var(--text-3)', fontWeight: 700 }}>·</span>
            <span style={{ fontSize: 11, color: 'var(--text-3)', fontWeight: 700 }}>
              {isFiltered
                ? t('filteredEntryCount', { shown: visibleCosts.length, total: costs.length })
                : t('entryCount', { count: costs.length })}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label
              htmlFor="default-entry-currency-select"
              style={{ fontSize: 13, color: 'var(--text-2)', fontWeight: 600 }}
            >
              {t('defaultCurrency')}
            </label>
            <Select
              id="default-entry-currency-select"
              data-testid="default-entry-currency-select"
              className="tool-input"
              style={{ width: 'auto', fontSize: 12, padding: '2px 8px', lineHeight: 1.1, minHeight: 28 }}
              value={defaultEntryCurrency}
              options={tripCurrencies}
              onChange={setDefaultEntryCurrency}
              aria-label={t('defaultCurrency')}
            />
          </div>
        </div>

        <BulkActionBar
          selectedCount={activeSelectedIds.length}
          onApply={handleBulkApply}
          onDeleteSelected={handleOpenBulkDelete}
          onClear={handleClearSelection}
          bulkCurrency={bulkCurrency}
          onBulkCurrencyChange={setBulkCurrency}
          currencies={tripCurrencies}
          stops={stops}
          onApplyLocation={handleBulkApplyLocation}
        />

        {costs.length > 0 && (
          <div className="ledger-filters" role="group" aria-label={t('ledgerFilters')}>
            <div className="ledger-filter">
              <label className="ledger-filter-label" htmlFor="ledger-filter-location">{t('filterLocation')}</label>
              <Select
                id="ledger-filter-location"
                className="tool-input ledger-filter-select"
                value={effectiveLocationFilter}
                options={locationFilterOptions.map((option) => option.value)}
                getOptionLabel={(value) => locationFilterOptions.find((option) => option.value === value)?.label ?? value}
                onChange={handleLocationFilterChange}
              />
            </div>
            <div className="ledger-filter">
              <label className="ledger-filter-label" htmlFor="ledger-filter-type">{t('type')}</label>
              <Select
                id="ledger-filter-type"
                className="tool-input ledger-filter-select"
                value={typeFilter}
                options={typeFilterOptions.map((option) => option.value)}
                getOptionLabel={(value) => typeFilterOptions.find((option) => option.value === value)?.label ?? value}
                onChange={handleTypeFilterChange}
              />
            </div>
            {isFiltered && (
              <button type="button" className="ledger-filter-clear" onClick={handleClearFilters}>
                {t('clearFilters')}
              </button>
            )}
          </div>
        )}

        {costs.length === 0 && !isAdding && (
          <div className="empty-state ledger-empty-state" data-testid="ledger-empty-state">
            <div className="empty-state-icon"><LedgerEmptyArt /></div>
            <div className="empty-state-text">{t('ledgerEmptyTitle')}</div>
            <div className="empty-state-sub">{t('ledgerEmptyHelp')}</div>
          </div>
        )}
        {costs.length > 0 && isFiltered && visibleCosts.length === 0 && (
          <div className="empty-state ledger-empty-state" data-testid="ledger-filtered-empty-state">
            <div className="empty-state-text">{t('filterNoMatchTitle')}</div>
            <div className="empty-state-sub">{t('filterNoMatchHelp')}</div>
            <button type="button" className="ledger-filter-clear" onClick={handleClearFilters}>{t('clearFilters')}</button>
          </div>
        )}
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
          modifiers={[restrictToVerticalAxis]}
        >
          <table className="ledger">
            {(visibleCosts.length > 0 || isAdding) && <thead>
              <tr>
                  <th scope="col" style={{ width: 26 }}><span className="sr-only">{t('reorderCostColumn')}</span></th>
                  <th scope="col" style={{ width: 26 }}><span className="sr-only">{t('selectCostColumn')}</span></th>
                  <th scope="col">{t('name')}</th>
                  <th scope="col" style={{ width: 60 }}>{t('currencyAbbreviation')}</th>
                  <th scope="col" style={{ width: 92 }}>{t('amount')}</th>
                  <th scope="col" style={{ width: 96 }}>{t('markup')}</th>
                  <th scope="col" style={{ width: 92 }}>{t('split')}</th>
                  <th scope="col" style={{ width: 60 }}>{t('who')}</th>
                  <th scope="col" style={{ width: 48 }}>{t('type')}</th>
                  <th scope="col" style={{ width: 96 }}>{t('total')}</th>
                  <th scope="col" style={{ width: 90 }}><span className="sr-only">{t('actions')}</span></th>
              </tr>
            </thead>}
            <tbody>
              <SortableContext items={visibleIds} strategy={verticalListSortingStrategy}>
                {visibleCosts.map((cost) =>
                  editingId === cost.id ? (
                    <EditRow
                      key={cost.id}
                      initial={cost}
                      currencies={tripCurrencies}
                      onSave={handleEditSave}
                      onCancel={() => setEditingId(null)}
                    />
                  ) : (
                    <CostRow
                      key={cost.id}
                      cost={cost}
                      currencies={tripCurrencies}
                      stopLabels={stopLabels}
                      isSelected={selectedIds.has(cost.id)}
                      onToggleSelect={() => toggleSelect(cost.id)}
                      onLocationChosen={setLastLocation}
                      dragDisabled={isFiltered}
                      onEdit={() => setEditingId(cost.id)}
                      onDuplicate={() => handleDuplicate(cost.id)}
                      onDelete={() => {
                        setIsBulkDeleteOpen(false);
                        setDeletingId(cost.id);
                      }}
                    />
                  )
                )}
              </SortableContext>

              {isAdding && (
                <EditRow
                  defaultCurrency={defaultEntryCurrency}
                  defaultLocation={defaultLocation}
                  currencies={tripCurrencies}
                  onSave={handleAddSave}
                  onCancel={() => setIsAdding(false)}
                />
              )}

              {!isAdding && (
                <tr className="add-row">
                  <td colSpan={11}>
                    <button className="add-row-btn" onClick={() => setIsAdding(true)} disabled={costs.length >= MAX_COST_ENTRIES}>
                      <Plus size={14} /> {t('addCostEntry')}
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </DndContext>
      </div>

      {deletingId && costToDelete && (
        <Modal
          icon={Trash2}
          title={t('deleteCostTitle')}
          body={t('deleteCostBody', { name: costToDelete.name })}
          confirmLabel={t('delete')}
          onConfirm={() => {
            deleteCost(deletingId);
            setDeletingId(null);
            setSelectedIds((prev) => {
              const next = new Set(prev);
              next.delete(deletingId);
              return next;
            });

            if (editingId === deletingId) {
              setEditingId(null);
            }
          }}
          onCancel={() => setDeletingId(null)}
        />
      )}

      {isBulkDeleteOpen && activeSelectedIds.length > 0 && (
        <Modal
          icon={Trash2}
          title={t('deleteSelectedCostsTitle', { count: activeSelectedIds.length })}
          body={t('deleteSelectedCostsBody', { count: activeSelectedIds.length })}
          confirmLabel={t('deleteSelected')}
          onConfirm={handleConfirmBulkDelete}
          onCancel={() => setIsBulkDeleteOpen(false)}
        />
      )}
    </>
  );
}
