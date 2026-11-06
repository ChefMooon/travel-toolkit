import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import DatePicker from '@/components/DatePicker/DatePicker';
import { isValidDateOnly } from '@/components/DatePicker/dateUtils';
import Select from '@/components/Select/Select';
import { useTripStore } from '@/store/tripStore';
import { getEffectiveCostDate, getStopLabels, resolveCostLocation } from '@/store/tripRoute';
import type { CostLocation, Stop } from '@/store/types';
import {
  CUSTOM_OPTION,
  buildWhereOptions,
  encodeLocation,
  formatCostDateRange,
} from './locationOptions';

interface CostLocationPickerProps {
  /** Prefix for element ids; must be unique per mounted picker. */
  id: string;
  stops: Stop[];
  location: CostLocation | undefined;
  /** Date override (YYYY-MM-DD) or undefined when the date is inherited. */
  date: string | undefined;
  onLocationChange: (location: CostLocation | undefined) => void;
  onDateChange: (date: string | undefined) => void;
  /** Reports whether this picker's own (portalled) calendar is open. */
  onDateCalendarOpenChange?: (open: boolean) => void;
  /** Lay Where and Date out in one wrapping row (the cost form). Default stacks (chip popover). */
  inline?: boolean;
  /** Trip dates shown in the date calendar; default to the trip store. */
  tripStartDate?: string;
  tripEndDate?: string;
}

/** Where a cost belongs on the route, plus an optional date override. Shared by the ledger chip and the cost form. */
export default function CostLocationPicker({
  id,
  stops,
  location,
  date,
  onLocationChange,
  onDateChange,
  onDateCalendarOpenChange,
  inline = false,
  tripStartDate,
  tripEndDate,
}: CostLocationPickerProps) {
  const { t } = useTranslation();
  const storeStart = useTripStore((s) => s.tripStartDate);
  const storeEnd = useTripStore((s) => s.tripEndDate);
  const rangeStart = tripStartDate ?? storeStart;
  const rangeEnd = tripEndDate ?? storeEnd;
  const [customMode, setCustomMode] = useState(false);
  const [dateDraft, setDateDraft] = useState(date ?? '');

  const options = useMemo(() => buildWhereOptions(stops, location, t), [stops, location, t]);
  const labels = useMemo(() => getStopLabels(stops), [stops]);
  const labelByValue = useMemo(() => new Map(options.map((option) => [option.value, option.label])), [options]);
  const resolved = resolveCostLocation({ location }, stops);
  const selectValue = customMode && stops.length >= 2 ? CUSTOM_OPTION : encodeLocation(resolved);

  const handleWhereChange = (value: string) => {
    if (value === CUSTOM_OPTION) {
      const from = resolved.kind === 'leg' ? resolved.from : stops[0];
      const to = resolved.kind === 'leg' ? resolved.to : stops[1];
      if (!from || !to) return;
      setCustomMode(true);
      onLocationChange({ kind: 'leg', fromStopId: from.id, toStopId: to.id });
      return;
    }
    setCustomMode(false);
    onLocationChange(options.find((option) => option.value === value)?.location);
  };

  const legFrom = resolved.kind === 'leg' ? resolved.from.id : stops[0]?.id;
  const legTo = resolved.kind === 'leg' ? resolved.to.id : stops[1]?.id;
  const showCustom = customMode && stops.length >= 2 && !!legFrom && !!legTo;
  const stopIds = stops.map((stop) => stop.id);
  const stopLabel = (stopId: string) => labels.get(stopId) ?? stopId;

  const handleDateChange = (value: string) => {
    setDateDraft(value);
    if (!value) onDateChange(undefined);
    else if (isValidDateOnly(value)) onDateChange(value);
  };

  const inherited = date ? null : getEffectiveCostDate({ location }, stops);
  const hasOverride = !!date;
  const dateInvalid = dateDraft !== '' && !isValidDateOnly(dateDraft);

  return (
    <div className={inline ? 'cost-where cost-where--inline' : 'cost-where'}>
      <div className="cost-where-fields">
        <div className="ef">
          <label className="ef-lbl" htmlFor={`${id}-where`}>{t('costWhere')}</label>
          <Select
            id={`${id}-where`}
            className="ef-select cost-where-select"
            value={selectValue}
            options={options.map((option) => option.value)}
            getOptionLabel={(value) => labelByValue.get(value) ?? value}
            onChange={handleWhereChange}
          />
        </div>
        {showCustom && (
          <>
            <div className="ef">
              <label className="ef-lbl" htmlFor={`${id}-from`}>{t('whereFrom')}</label>
              <Select
                id={`${id}-from`}
                className="ef-select cost-where-select"
                value={legFrom}
                options={stopIds.filter((stopId) => stopId !== legTo)}
                getOptionLabel={stopLabel}
                onChange={(from) => onLocationChange({ kind: 'leg', fromStopId: from, toStopId: legTo })}
              />
            </div>
            <div className="ef">
              <label className="ef-lbl" htmlFor={`${id}-to`}>{t('whereTo')}</label>
              <Select
                id={`${id}-to`}
                className="ef-select cost-where-select"
                value={legTo}
                options={stopIds.filter((stopId) => stopId !== legFrom)}
                getOptionLabel={stopLabel}
                onChange={(to) => onLocationChange({ kind: 'leg', fromStopId: legFrom, toStopId: to })}
              />
            </div>
          </>
        )}
      </div>
      {stops.length === 0 && <p className="cost-where-hint">{t('whereNoStops')}</p>}
      <div className="cost-where-date">
        <DatePicker
          id={`${id}-date`}
          label={t('costDate')}
          value={dateDraft}
          onChange={handleDateChange}
          invalid={dateInvalid}
          onOpenChange={onDateCalendarOpenChange}
          rangeStart={rangeStart || undefined}
          rangeEnd={rangeEnd || undefined}
        />
        <p className="cost-where-hint">
          {hasOverride
            ? t('costDateOverridden')
            : inherited
              ? t('costDateFromRoute', { date: formatCostDateRange(inherited, true) })
              : t('costDateNoneHint')}
        </p>
      </div>
    </div>
  );
}
