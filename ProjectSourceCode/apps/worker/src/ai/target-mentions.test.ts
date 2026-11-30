import { describe, expect, test } from 'vitest';

import { targetMentions } from './target-mentions.js';

describe('targetMentions', () => {
  test('catches codes, names, endings, demonyms and short forms of a target', () => {
    const cases: [string, string][] = [
      ['tyr', 'tyr is mine'],
      ['tyr', 'feeling very Tyrolian today'],
      ['alb', 'an Albanian bite'],
      ['ven', 'Venetian holiday incoming'],
      ['gre', "the Greeks won't see it coming"],
      ['stp', 'St Petersburg is cold'],
      ['stp', 'St. Petersburg is cold'],
      ['mid', 'MAO is mine'],
      ['eas', 'east med vibes'],
      ['eng', 'the Channel looks nice'],
      ['war', 'Warsaw or bust'],
      ['bur', 'A Burgundian adventure awaits'],
      ['tyr', 'heading into _Tyrolia_'],
      ['tyr', 'stay out of _TYR_'],
    ];
    for (const [target, text] of cases) {
      expect(targetMentions([target as never])?.test(text), text).toBe(true);
    }
  });

  test('lets everyday words through even when they spell a target', () => {
    const cases: [string, string][] = [
      ['war', 'this means war'],
      ['mid', 'that move was mid'],
      ['bot', 'you are a bot'],
      ['pie', 'easy as pie'],
      ['rom', 'Romeo and Juliet'],
      ['kie', 'kielbasa time'],
      ['tri', 'neat trick'],
    ];
    for (const [target, text] of cases) {
      expect(targetMentions([target as never])?.test(text), text).toBe(false);
    }
  });

  test('has nothing to match without targets', () => {
    expect(targetMentions([])).toBeNull();
  });
});
