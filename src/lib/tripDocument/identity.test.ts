import { describe, expect, it } from 'vitest';
import { refOfSlot, sameTrip } from './identity';

describe('trip identity', () => {
  it('sameTrip compares uuids when both exist', () => {
    expect(sameTrip({ tripId: '1', uuid: 'a' }, { tripId: '2', uuid: 'a' })).toBe(true);
    expect(sameTrip({ tripId: '1', uuid: 'a' }, { tripId: '1', uuid: 'b' })).toBe(false);
  });
  it('sameTrip falls back to tripId when either uuid is missing', () => {
    expect(sameTrip({ tripId: '1', uuid: 'a' }, { tripId: '1' })).toBe(true);
    expect(sameTrip({ tripId: '1', uuid: '' }, { tripId: '1', uuid: 'b' })).toBe(true);
  });
  it('refOfSlot uses data meta uuid and the slot tripId', () => {
    expect(refOfSlot({ tripId: 'label', data: { tripId: 'data', meta: { uuid: 'u' } } as never })).toEqual({ tripId: 'label', uuid: 'u' });
  });
});
