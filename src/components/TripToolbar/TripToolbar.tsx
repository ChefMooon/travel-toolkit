import { useCallback, useEffect, useRef, useState } from 'react';
import { Calculator, RotateCcw, Undo2, Redo2, Trash2 } from 'lucide-react';
import ToolStamp from '@/components/ToolStamp';
import NumericInput from '@/components/NumericInput/NumericInput';
import { useTripStore } from '@/store/tripStore';
import { useToastStore } from '@/store/toastStore';
import Modal from '@/components/Modal';
import { getDefaultSlotLabel, MAX_TRIP_NAME_LENGTH } from '@/store/types';
import {
  getTripSaveStatus,
  useSaveSlotStore,
  type TripSaveStatus,
} from '@/store/saveSlotStore';
import SaveDataPanel from '@/components/SaveDataPanel';
import Tooltip from '@/components/Tooltip';
import { useDraftStore } from '@/store/draftStore';
import { isPersistDurabilityUnsafe } from '@/store/persist/durability';
import SaveSplitButton, { type SavePanelMode } from './SaveSplitButton';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

function getTripSaveStatusMessage(
  status: TripSaveStatus,
  slots: ReturnType<typeof useSaveSlotStore.getState>['slots'],
  labels: ReturnType<typeof useSaveSlotStore.getState>['labels'],
  t: TFunction,
): string {
  if (status.type === 'not-saved') {
    return status.hasUnsavedChanges
      ? t('unsavedTripStatus')
      : t('notSavedTripStatus');
  }

  const slotLabel =
    slots[status.slotIndex]?.label ??
    labels[status.slotIndex] ??
    getDefaultSlotLabel(status.slotIndex);

  if (status.type === 'saved') {
    return t('savedTripStatus', { slot: slotLabel });
  }

  return t('changedSavedTripStatus', { slot: slotLabel });
}

export default function TripToolbar() {
  const { t } = useTranslation();
  const tripId = useTripStore((s) => s.tripId);
  const setTripId = useTripStore((s) => s.setTripId);
  const tripName = useTripStore((s) => s.tripName);
  const setTripName = useTripStore((s) => s.setTripName);
  const globalMarkup = useTripStore((s) => s.globalMarkup);
  const setGlobalMarkup = useTripStore((s) => s.setGlobalMarkup);
  const isDirty = useTripStore((s) => s.isDirty);
  const dateDraftError = useTripStore((s) => s.dateDraftError);
  const canUndo = useTripStore((s) => s.canUndo);
  const canRedo = useTripStore((s) => s.canRedo);
  const undo = useTripStore((s) => s.undo);
  const redo = useTripStore((s) => s.redo);
  const getSnapshot = useTripStore((s) => s.getSnapshot);
  const resetTrip = useTripStore((s) => s.resetTrip);
  const slots = useSaveSlotStore((s) => s.slots);
  const labels = useSaveSlotStore((s) => s.labels);
  const pushToast = useToastStore((s) => s.pushToast);
  const setDraft = useDraftStore((s) => s.setDraft);

  const [showReset, setShowReset] = useState(false);
  const [tripSaveStatus, setTripSaveStatus] = useState<TripSaveStatus | null>(null);
  const [showSavePanel, setShowSavePanel] = useState(false);
  const [savePanelMode, setSavePanelMode] = useState<SavePanelMode>('browse');
  const [saveContinuationArmed, setSaveContinuationArmed] = useState(false);
  const [tripNameFocused, setTripNameFocused] = useState(false);
  const [tripIdInput, setTripIdInput] = useState(tripId);
  const [editingMarkup, setEditingMarkup] = useState(false);
  const [markupInput, setMarkupInput] = useState(String(globalMarkup));
  const saveContinuationArmedRef = useRef(false);
  const savePanelOpenedFromNewTripRef = useRef(false);
  const newTripDecisionGenerationRef = useRef(0);

  useEffect(() => {
    setTripIdInput(tripId);
  }, [tripId]);

  useEffect(() => {
    setDraft('trip-id', tripIdInput !== tripId);
    return () => setDraft('trip-id', false);
  }, [setDraft, tripId, tripIdInput]);

  useEffect(() => {
    setDraft('trip-markup', editingMarkup && markupInput !== String(globalMarkup));
    return () => setDraft('trip-markup', false);
  }, [editingMarkup, globalMarkup, markupInput, setDraft]);

  useEffect(() => {
    if (editingMarkup) return;
    setMarkupInput(String(globalMarkup));
  }, [globalMarkup, editingMarkup]);

  const handleMarkupBlur = useCallback(() => {
    const val = parseFloat(markupInput);
    if (!Number.isNaN(val) && val >= 0) {
      setGlobalMarkup(val);
    } else {
      setMarkupInput(String(globalMarkup));
    }
    setEditingMarkup(false);
  }, [markupInput, setGlobalMarkup, globalMarkup]);

  const handleTripIdBlur = useCallback(() => {
    if (tripIdInput !== tripId) {
      setTripId(tripIdInput);
    }
  }, [tripId, tripIdInput, setTripId]);

  const handleOpenNewTripDecision = useCallback(() => {
    newTripDecisionGenerationRef.current += 1;
    setTripSaveStatus(getTripSaveStatus(slots, getSnapshot(), isDirty));
    setShowReset(true);
  }, [getSnapshot, isDirty, slots]);

  const clearSaveContinuation = useCallback(() => {
    saveContinuationArmedRef.current = false;
    setSaveContinuationArmed(false);
  }, []);

  // Without a home slot the panel opens straight into choosing one. With a home slot it opens to
  // browse, as before: the home card's Save (or another slot) finishes the continuation there.
  const handleSaveAndStartNewTrip = useCallback(() => {
    newTripDecisionGenerationRef.current += 1;
    const status = getTripSaveStatus(useSaveSlotStore.getState().slots, getSnapshot(), isDirty);
    saveContinuationArmedRef.current = true;
    setSaveContinuationArmed(true);
    savePanelOpenedFromNewTripRef.current = true;
    setShowReset(false);
    setSavePanelMode(status.type === 'not-saved' ? 'pick' : 'browse');
    setShowSavePanel(true);
  }, [getSnapshot, isDirty]);

  const handleSaveComplete = useCallback(() => {
    if (!saveContinuationArmedRef.current) {
      return;
    }
    const dateDraftError = useTripStore.getState().dateDraftError;
    if (dateDraftError) {
      pushToast({ type: 'warning', title: t('tripDatesNeedAttention'), message: t('invalidTripDateDraft') });
      return;
    }

    saveContinuationArmedRef.current = false;
    setSaveContinuationArmed(false);
    savePanelOpenedFromNewTripRef.current = false;
    setShowSavePanel(false);
    setSavePanelMode('browse');
    setShowReset(false);
    resetTrip();
    pushToast({
      type: 'success',
      title: t('savedAndStartedNewTrip'),
      message: t('savedBeforeNewTrip'),
    });
  }, [pushToast, resetTrip, t]);

  const handleCancelSaveContinuation = useCallback(() => {
    clearSaveContinuation();
  }, [clearSaveContinuation]);

  const handleSavePanelClose = useCallback(() => {
    const returnToNewTripDecision = savePanelOpenedFromNewTripRef.current;
    savePanelOpenedFromNewTripRef.current = false;
    clearSaveContinuation();
    setShowSavePanel(false);
    setSavePanelMode('browse');
    setShowReset(returnToNewTripDecision);
  }, [clearSaveContinuation]);

  const handleOpenSavePanel = useCallback((mode: SavePanelMode = 'browse') => {
    savePanelOpenedFromNewTripRef.current = false;
    clearSaveContinuation();
    setSavePanelMode(mode);
    setShowSavePanel(true);
  }, [clearSaveContinuation]);

  const handleStartFreshWithoutSaving = useCallback(async () => {
    const decisionGeneration = newTripDecisionGenerationRef.current;
    if (tripSaveStatus?.type === 'saved') {
      const store = useSaveSlotStore.getState();
      const trip = useTripStore.getState();
      const status = getTripSaveStatus(store.slots, trip.getSnapshot(), trip.isDirty);
      if (isPersistDurabilityUnsafe(['trip', 'saveSlots'])
        || status.type !== 'saved') {
        setTripSaveStatus(status.type === 'saved' ? { type: 'unsaved-changes', slotIndex: status.slotIndex } : status);
        return;
      }
      const snapshotBefore = JSON.stringify(trip.getSnapshot());
      const verified = await store.verifySavedSlot(status.slotIndex);
      if (decisionGeneration !== newTripDecisionGenerationRef.current) return;
      const currentTrip = useTripStore.getState();
      const currentSlots = useSaveSlotStore.getState();
      const currentStatus = getTripSaveStatus(currentSlots.slots, currentTrip.getSnapshot(), currentTrip.isDirty);
      if (!verified.ok || isPersistDurabilityUnsafe(['trip', 'saveSlots'])
        || JSON.stringify(currentTrip.getSnapshot()) !== snapshotBefore
        || currentStatus.type !== 'saved' || currentStatus.slotIndex !== status.slotIndex) {
        setTripSaveStatus(currentStatus.type === 'saved'
          ? { type: 'unsaved-changes', slotIndex: currentStatus.slotIndex }
          : currentStatus);
        return;
      }
    }
    const dateDraftError = useTripStore.getState().dateDraftError;
    if (dateDraftError) {
      pushToast({ type: 'warning', title: t('tripDatesNeedAttention'), message: t('discardDateDraftWarning') });
    }
    savePanelOpenedFromNewTripRef.current = false;
    clearSaveContinuation();
    resetTrip();
    setShowReset(false);
  }, [clearSaveContinuation, pushToast, resetTrip, t, tripSaveStatus]);

  const handleCancelNewTripDecision = useCallback(() => {
    newTripDecisionGenerationRef.current += 1;
    savePanelOpenedFromNewTripRef.current = false;
    clearSaveContinuation();
    setShowReset(false);
  }, [clearSaveContinuation]);

  const tripSaveStatusMessage = tripSaveStatus
    ? getTripSaveStatusMessage(tripSaveStatus, slots, labels, t)
    : '';
  const currentTripIsSaved = tripSaveStatus?.type === 'saved';
  const newTripDialogBody =
    currentTripIsSaved
      ? `${tripSaveStatusMessage} ${t('newTripSavedPrompt')}`
      : `${tripSaveStatusMessage} ${t('newTripUnsavedPrompt')}`;
  const guardedNewTripDialogBody = dateDraftError
    ? `${newTripDialogBody} ${t('invalidDateDraftPrompt')}`
    : newTripDialogBody;

  return (
    <>
      <header className="trip-toolbar">
        <div className="trip-toolbar-center">
          <div className="rule-btn trip-pill">
            <span className="trip-pill-stamp" data-tool="trip">
              <ToolStamp icon={Calculator} size="mini" />
            </span>
            <input
              className="trip-pill-text"
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              onFocus={() => setTripNameFocused(true)}
              onBlur={() => setTripNameFocused(false)}
              maxLength={MAX_TRIP_NAME_LENGTH}
              aria-label={t('tripName')}
            />
            {tripNameFocused && tripName ? (
              <button
                type="button"
                className="trip-pill-clear"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setTripName('');
                }}
                aria-label={t('clearTripName')}
              >
                ×
              </button>
            ) : (
              <span className="trip-pill-edit">✎</span>
            )}
          </div>
        </div>

        <div className="trip-toolbar-id-row">
          <div className="trip-id-pill" data-tool="trip">
            <span className="trip-id-pill-label">{t('tripId')}</span>
            <input
              className="trip-id-pill-input"
              value={tripIdInput}
              onChange={(e) => setTripIdInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onBlur={handleTripIdBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  handleTripIdBlur();
                }
              }}
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]{6}"
              aria-label={t('tripId')}
            />
          </div>
        </div>

        <div className="trip-toolbar-right">
          <div className="trip-history-controls" role="group" aria-label={t('tripHistory')}>
            <Tooltip content={t('undoTip')}>
              <button type="button" className="rule-btn" aria-label={t('undo')} disabled={!canUndo} onClick={undo}><Undo2 size={16} /></button>
            </Tooltip>
            <Tooltip content={t('redoTip')}>
              <button type="button" className="rule-btn" aria-label={t('redo')} disabled={!canRedo} onClick={redo}><Redo2 size={16} /></button>
            </Tooltip>
          </div>
          {editingMarkup ? (
            <div className="rule-btn markup-pill markup-pill--editing" role="group" aria-label={t('markupEditor')}>
              <span>{t('markup')}</span>
              <NumericInput
                className="markup-num"
                step="0.1"
                shiftSteps={10}
                acceleratedSteps={100}
                min="0"
                value={markupInput}
                onChange={(e) => setMarkupInput(e.target.value)}
                onBlur={handleMarkupBlur}
                onKeyDown={(e) => e.key === 'Enter' && handleMarkupBlur()}
                autoFocus
                aria-label={t('markupPercentage')}
              />
            </div>
          ) : (
            <button type="button" className="rule-btn markup-pill" onClick={() => setEditingMarkup(true)}>
              <span>{t('markup')}</span>
              <span className="markup-num">{globalMarkup}%</span>
            </button>
          )}

          <Tooltip content={t('newTrip')}>
            <button
              type="button"
              className="rule-btn btn-new-trip"
              onClick={handleOpenNewTripDecision}
              aria-label={t('startNewTrip')}
            >
              <RotateCcw size={12} /> <span>{t('newTrip')}</span>
            </button>
          </Tooltip>

          <SaveSplitButton panelOpen={showSavePanel} onOpenPanel={handleOpenSavePanel} />
        </div>
      </header>

      {showReset ? (
        <Modal
          icon={Trash2}
          title={t('startNewTripTitle')}
          body={guardedNewTripDialogBody}
          secondaryActionLabel={currentTripIsSaved ? undefined : t('saveAndStartNewTrip')}
          onSecondaryAction={currentTripIsSaved ? undefined : handleSaveAndStartNewTrip}
          confirmLabel={currentTripIsSaved ? t('startNewTripConfirm') : t('startFreshNoSave')}
          onConfirm={handleStartFreshWithoutSaving}
          onCancel={handleCancelNewTripDecision}
        />
      ) : null}

      <SaveDataPanel
        open={showSavePanel}
        onClose={handleSavePanelClose}
        mode={savePanelMode}
        onSaveComplete={saveContinuationArmed ? handleSaveComplete : undefined}
        onCancelSaveContinuation={
          saveContinuationArmed ? handleCancelSaveContinuation : undefined
        }
      />
    </>
  );
}
