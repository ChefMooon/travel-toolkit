import { describe, expect, it } from 'vitest';
import type { SaveSlot } from '@/store/types';
import { getSlotOrder } from './slotOrder';

const slot = (tripName: string, tripStartDate?: string, tripEndDate?: string) =>
  ({ tripName, data: { tripStartDate, tripEndDate } }) as unknown as SaveSlot;

const order = (slots: Array<SaveSlot | null>, sort: 'manual' | 'name' | 'date') =>
  getSlotOrder(slots, sort, 'en-US');

describe('getSlotOrder', () => {
  it('manual is stored order', () => {
    expect(order([slot('B'), null, slot('A')], 'manual')).toEqual([0, 1, 2]);
  });
  it('name ignores case, empty last', () => {
    expect(order([null, slot('bali'), slot('Amsterdam')], 'name')).toEqual([2, 1, 0]);
  });
  it('name is numeric', () => {
    expect(order([slot('Trip 10'), slot('Trip 2')], 'name')).toEqual([1, 0]);
  });
  it('blank name after named, before empty', () => {
    expect(order([null, slot('  '), slot('Zurich')], 'name')).toEqual([2, 1, 0]);
  });
  it('equal names keep slot order', () => {
    expect(order([slot('Rome'), slot('rome')], 'name')).toEqual([0, 1]);
  });
  it('date earliest first', () => {
    expect(order([slot('A', '2027-03-10'), slot('B', '2027-01-05'), slot('C', '2026-06-01')], 'date')).toEqual([2, 1, 0]);
  });
  it('no date after dated, before empty', () => {
    expect(order([null, slot('A'), slot('B', '2027-01-05')], 'date')).toEqual([2, 1, 0]);
  });
  it('invalid date treated as no date', () => {
    expect(order([slot('A', '2027-13-40'), slot('B', '2027-01-05')], 'date')).toEqual([1, 0]);
  });
  it('same start: earlier end first, no end = start', () => {
    expect(
      order([slot('A', '2027-01-05', '2027-01-20'), slot('B', '2027-01-05', '2027-01-09'), slot('C', '2027-01-05')], 'date'),
    ).toEqual([2, 1, 0]);
  });
  it('same dates: by name', () => {
    expect(order([slot('B', '2027-01-05'), slot('A', '2027-01-05')], 'date')).toEqual([1, 0]);
  });
  it('undated trips order by name', () => {
    expect(order([slot('Zurich'), slot('Bali')], 'date')).toEqual([1, 0]);
  });
  it('input not modified', () => {
    const input = [slot('B'), null, slot('A')];
    const copy = [...input];
    order(input, 'name');
    expect(input).toEqual(copy);
  });
});
