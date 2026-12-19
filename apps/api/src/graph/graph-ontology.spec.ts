import { graphLinks } from './graph-ontology';

describe('business graph contact relationships', () => {
  const activityId = '11111111-1111-4111-8111-111111111111';
  const contactId = '22222222-2222-4222-8222-222222222222';

  it('does not label an activity contact as the customer primary contact', () => {
    expect(
      graphLinks('activity', { id: activityId, contactId }),
    ).toContainEqual({
      source: 'activity:' + activityId,
      target: 'contact:' + contactId,
      type: 'RELATED_CONTACT',
    });
    expect(
      graphLinks('activity', { id: activityId, contactId }).some(
        (link) => link.type === 'PRIMARY_CONTACT',
      ),
    ).toBe(false);
  });

  it('keeps an opportunity primary contact explicitly marked as primary', () => {
    expect(
      graphLinks('opportunity', { id: activityId, primaryContactId: contactId }),
    ).toContainEqual({
      source: 'opportunity:' + activityId,
      target: 'contact:' + contactId,
      type: 'PRIMARY_CONTACT',
    });
  });
});
