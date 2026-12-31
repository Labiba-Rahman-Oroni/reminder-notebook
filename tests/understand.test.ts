import { describe, expect, it } from 'vitest';
import { answered, type Item, missing, understand } from '@/lib/understand';

// A Thursday, at ten in the morning.
const now = new Date(2026, 11, 31, 10, 0);
const read = (text: string) => understand(text, now);
const one = (text: string) => {
  const { items } = read(text);
  expect(items).toHaveLength(1);
  return items[0]!;
};
const H = 60;

describe('exams, deadlines and reminders', () => {
  it('reads the example of the history exam, with and without full stops', () => {
    for (const text of [
      'I have my History exam on Sunday at around 8 AM. Remind me 6 hours before the exam.',
      'i have my history exam on sunday at around 8:00 a.m. remind me 6 hours before the exam',
    ])
      expect(one(text)).toMatchObject({
        ...{ kind: 'exam', title: 'History Exam', subject: 'History', day: '2027-01-03' },
        ...{ minutes: 8 * H, unsure: false, remind: [6 * H] },
      });
  });
  it('reads the other examples', () => {
    for (const [text, kind, title, day] of [
      ['আগামীকাল আমার গণিত পরীক্ষা।', 'exam', 'গণিত পরীক্ষা', '2027-01-01'],
      [
        'I have my French speaking test the day after tomorrow.',
        'exam',
        'French Speaking Test',
        '2027-01-02',
      ],
      ['পরশু আমার programming quiz আছে।', 'exam', 'Programming Quiz', '2027-01-02'],
      ['My assignment submission is next Monday.', 'deadline', 'Assignment Submission', '2027-01-04'],
      ['আগামী শুক্রবার আমার French quiz আছে।', 'exam', 'French Quiz', '2027-01-01'],
      ['porshu amar programming quiz ache', 'exam', 'Programming Quiz', '2027-01-02'],
    ])
      expect(one(text!)).toMatchObject({ kind, title, day, minutes: null });
  });
  it('reads Bangla numbers, parts of the day and reminders', () => {
    expect(one('আগামী রবিবার সকাল ৮টায় আমার ইতিহাস পরীক্ষা। ৬ ঘণ্টা আগে আমাকে মনে করিয়ে দিও।')).toMatchObject({
      ...{ title: 'ইতিহাস পরীক্ষা', day: '2027-01-03', minutes: 8 * H, remind: [6 * H] },
    });
    expect(one('কাল বিকেল সাড়ে ৪টায় ফিজিক্স ক্লাস আছে')).toMatchObject({
      title: 'Physics Class',
      minutes: 16.5 * H,
    });
    expect(one('আমার বাংলা পরীক্ষা ৫ তারিখ সকাল দশটায়')).toMatchObject({ day: '2027-01-05', minutes: 10 * H });
    expect(one('১৫ জানুয়ারি রাত ১১টা ৫৯ মিনিটে প্রজেক্ট সাবমিশন')).toMatchObject({
      ...{ title: 'Project Submission', day: '2027-01-15', minutes: 23 * H + 59 },
    });
  });
  it('keeps two exams in one sentence apart', () => {
    expect(
      read('I have a math quiz on Monday and a physics exam on Wednesday at 10 am').items.map((i) => [
        i.title,
        i.day,
      ]),
    ).toEqual([
      ['Math Quiz', '2027-01-04'],
      ['Physics Exam', '2027-01-06'],
    ]);
  });
  it('rings a plain reminder at its time', () => {
    expect(one('Remind me to call mom at 5 pm')).toMatchObject({
      title: 'Call Mom',
      day: '2026-12-31',
      nudge: true,
    });
    // Five has passed by then.
    expect(understand('Remind me to call mom at 5 pm', new Date(2026, 11, 31, 18)).items[0]!.day).toBe(
      '2027-01-01',
    );
  });
});
describe('study notes', () => {
  it('finds what the teacher called important', () => {
    for (const text of [
      'পরশুদিন আমার French speaking test আছে। মিস বোসে affirmative sentence আর WH-question টাইপের questions গুলো important বলেছে।',
      'পরশুদিন আমার ফ্রেঞ্চ স্পিকিং টেস্ট আছে মিস বলেছে অ্যাফার্মেটিভ সেন্টেন্স আর WH-question টাইপের কোশ্চেন গুলো ইম্পর্ট্যান্ট',
    ]) {
      const { items, topics } = read(text);
      expect(items).toMatchObject([
        { kind: 'exam', title: 'French Speaking Test', subject: 'French', day: '2027-01-02' },
      ]);
      expect(topics).toEqual([
        { title: 'Affirmative Sentence', important: true },
        { title: 'WH-question', important: true },
      ]);
    }
  });
  it('knows which exam they are for', () => {
    const { items, topics, about } = read(
      'Sir said chapter 5 and chapter 7 are important for the physics exam',
    );
    expect([items, topics.map((t) => t.title), about]).toEqual([[], ['Chapter 5', 'Chapter 7'], 'Physics']);
  });
});
describe('what is not to be saved', () => {
  it('leaves small talk, the past and what is called off alone', () => {
    for (const text of [
      'The weather is nice today.',
      'আজকে আবহাওয়া খুব সুন্দর',
      'I am free on Sunday',
      'Yesterday I had a physics exam',
      'There is no class tomorrow',
      'আমি এখনো কাজটা শুরু করিনি।',
    ])
      expect(read(text)).toMatchObject({ items: [], topics: [], done: null });
  });
  it('hears that something is finished', () => {
    expect(read('আমার CSE Assignment Complete হয়ে গেছে।')).toMatchObject({
      items: [],
      done: 'CSE Assignment',
    });
    expect(read('I finished the lab report')).toMatchObject({ items: [], done: 'Lab Report' });
  });
});
describe('questions', () => {
  const asks = (text: string) => missing(one(text), now);
  const then = (i: Item, text: string) => answered(i, missing(i, now)!, text, now)!;
  it('asks for a day, and never makes one up', () => {
    const i = one('Remind me about my project submission.');
    expect([i.title, i.day, missing(i, now)]).toEqual(['Project Submission', null, 'date']);
    expect(then(i, 'আগামী রবিবার')).toMatchObject({ day: '2027-01-03' });
    expect(answered(i, 'date', 'hmm', now)).toBeNull();
  });
  it('asks morning or evening when an hour can be both', () => {
    const i = one('আমার রবিবার ৮টায় পরীক্ষা');
    expect(missing(i, now)).toBe('half');
    expect(then(i, 'সকাল')).toMatchObject({ minutes: 8 * H, unsure: false });
    expect(then(i, 'in the evening')).toMatchObject({ minutes: 20 * H });
  });
  it('asks for the time only when a reminder needs it', () => {
    expect(asks('I have a history exam on Sunday')).toBeNull();
    const i = one('I have a history exam on Sunday, remind me 6 hours before');
    expect(missing(i, now)).toBe('time');
    expect(then(i, '8 am')).toMatchObject({ minutes: 8 * H, unsure: false });
  });
  it('does not take a day that has just gone by for next year', () => {
    const i = one('আমার ২৮ ডিসেম্বর Assignment Submission আছে।');
    expect(missing(i, now)).toBe('year');
    expect(missing(then(i, 'হ্যাঁ'), now)).toBeNull();
    expect(then(i, 'January 28')).toMatchObject({ day: '2027-01-28', far: false });
    expect(asks('I have a quiz today at 8 am')).toBe('past');
  });
});
