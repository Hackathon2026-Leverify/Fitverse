// SAMPLE DATA. Gyms, people, trainers, offers and prices are invented for this prototype.
// Real data here: food values (USDA FoodData Central, FNDDS) and the map (OpenStreetMap).
const M = 'mixed', W = 'women', G = 'men';
const gym = (id, name, area, x, y, price, rating, reviews, o) => ({ id, name, area, x, y, price, rating, reviews, week: Math.round(price * .35 / 100) * 100, dayPass: Math.round(price * .09 / 50) * 50, ...o });
export const EQUIP = ['Barbells', 'Dumbbells', 'Squat racks', 'Machines', 'Cables', 'Cardio deck', 'Kettlebells', 'Turf'];
export const FACIL = ['Parking', 'Showers', 'Lockers', 'Sauna', 'Pool', 'Prayer area', 'Café', 'AC'];
export const GYMS = [
  gym('iron-hall', 'Iron Hall', 'Gulberg', 190, -170, 9500, 4.7, 212, { cap: 120, busy: [.55, .92], src: 'live', passport: 2, verified: 1, trainers: 6, equip: [0, 1, 2, 3, 4, 5], facil: [0, 1, 2, 5, 7], hours: [[6, 11, M], [11, 16, W], [16, 24, M]], about: 'Eight racks, two deadlift platforms and a front desk that knows your name.' }),
  gym('studio-noor', 'Studio Noor', 'Model Town', -332, 700, 7000, 4.8, 164, { cap: 60, busy: [.5, .6], src: 'live', passport: 1, verified: 1, trainers: 5, equip: [1, 3, 4, 5, 6], facil: [0, 1, 2, 5, 6, 7], hours: [[7, 21, W]], about: 'A women-only floor with free weights first and mirrors second.' }),
  gym('block-barbell', 'Block Barbell', 'Johar Town', -1093, 1240, 4500, 4.3, 98, { cap: 80, busy: [.35, .95], src: 'est', passport: 1, verified: 1, trainers: 2, equip: [0, 1, 2, 3], facil: [2, 5], hours: [[6, 12, G], [16, 24, G]], about: 'Small, loud and cheap. Chalk is allowed.' }),
  gym('the-cage', 'The Cage', 'Cavalry Ground', 662, 200, 12000, 4.6, 187, { cap: 140, busy: [.6, .85], src: 'live', passport: 2, verified: 1, trainers: 9, equip: [0, 1, 2, 3, 4, 5, 6, 7], facil: [0, 1, 2, 3, 6, 7], hours: [[5, 24, M]], about: 'Turf lane, rigs and a proper conditioning corner.' }),
  gym('canal-strength', 'Canal Strength', 'Garden Town', -330, 190, 6000, 4.5, 143, { cap: 90, busy: [.4, .66], src: 'est', passport: 1, verified: 1, trainers: 3, equip: [0, 1, 2, 4, 5], facil: [0, 1, 2, 5, 7], hours: [[6, 10, M], [10, 14, W], [14, 23, M]], about: 'A steady neighbourhood gym that empties out after eight.' }),
  gym('phase-five', 'Phase Five Performance', 'DHA Phase V', 1318, 1410, 18000, 4.9, 256, { cap: 200, busy: [.6, .7], src: 'live', passport: 3, verified: 1, trainers: 14, equip: [0, 1, 2, 3, 4, 5, 6, 7], facil: [0, 1, 2, 3, 4, 5, 6, 7], hours: [[5, 24, M]], about: 'Two floors, a 20 metre pool and a recovery room.' }),
  gym('shadman-room', 'Shadman Weight Room', 'Shadman', -309, -800, 3500, 4.0, 61, { cap: 45, busy: [.3, .8], src: 'est', passport: 1, verified: 1, trainers: 1, equip: [0, 1, 3], facil: [2, 5], hours: [[6, 11, G], [16, 23, G]], about: 'One room, one bench press queue, no contracts.' }),
  gym('anarkali-akhara', 'Anarkali Akhara', 'Anarkali', -773, -1560, 2500, 4.2, 47, { cap: 40, busy: [.5, .5], src: 'none', passport: 0, verified: 0, trainers: 1, equip: [6, 7], facil: [2], hours: [[5, 10, G], [16, 21, G]], about: 'Wrestling-style conditioning: clubs, rope and bodyweight.' }),
  gym('daylight', 'Daylight Women’s Gym', 'Cantt', 1064, 430, 8500, 4.7, 119, { cap: 70, busy: [.7, .55], src: 'live', passport: 2, verified: 1, trainers: 7, equip: [0, 1, 2, 3, 4, 5], facil: [0, 1, 2, 5, 6, 7], hours: [[6, 22, W]], about: 'Women-only, with childcare in the mornings.' }),
  gym('saddar-works', 'Saddar Works', 'Saddar', 954, -1070, 4000, 4.1, 73, { cap: 75, busy: [.35, .78], src: 'est', passport: 1, verified: 1, trainers: 2, equip: [0, 1, 3, 5], facil: [1, 2, 7], hours: [[6, 23, M]], about: 'Machines downstairs, free weights on the roof.' }),
  gym('wapda-athletic', 'Wapda Athletic', 'Wapda Town', -1661, 1980, 3800, 4.2, 54, { cap: 85, busy: [.3, .7], src: 'est', passport: 1, verified: 0, trainers: 2, equip: [0, 1, 2, 3, 5], facil: [0, 2, 5], hours: [[6, 23, M]], about: 'Lots of space and lots of parking.' }),
  gym('still-movement', 'Still Movement', 'Muslim Town', -633, -80, 5500, 4.6, 88, { cap: 35, busy: [.25, .4], src: 'live', passport: 1, verified: 1, trainers: 4, equip: [1, 4, 6], facil: [1, 2, 5, 7], hours: [[7, 12, M], [12, 16, W], [16, 22, M]], about: 'Capped at 35 people. No music in the mornings.' }),
  gym('summit', 'Summit Club', 'Upper Mall', 349, -920, 15000, 4.4, 171, { cap: 160, busy: [.5, .6], src: 'live', passport: 3, verified: 1, trainers: 10, equip: [0, 1, 2, 3, 4, 5], facil: [0, 1, 2, 3, 4, 6, 7], hours: [[6, 23, M]], about: 'Members-club manners, with a pool and a long sauna.' }),
  gym('township-power', 'Township Power', 'Township', -473, 1440, 3000, 3.9, 39, { cap: 60, busy: [.3, .88], src: 'est', passport: 1, verified: 0, trainers: 0, equip: [0, 1, 2], facil: [2], hours: [[7, 24, G]], about: 'Three racks and a lot of plates.' }),
].map((g, i) => {
  // Hourly occupancy, 0 to 100, from two peaks. Deterministic, so the prototype never flickers.
  g.crowd = Array.from({ length: 24 }, (_, h) => { if (!g.hours.some(s => h >= s[0] && h < s[1])) return null; const b = (c, w) => Math.exp(-((h - c) ** 2) / w); return Math.round(Math.min(98, 8 + 100 * Math.max(g.busy[0] * b(8, 5), g.busy[1] * b(18.6 + (i % 3) * .5, 9), .22 + ((i * 7 + h * 5) % 9) / 100))); });
  g.notes = [['Hamza T.', 5, 'Racks are free before 5 pm. After that, wait your turn.'], ['Rabia S.', 4, 'Clean, well lit, staff actually spot you.'], ['Omer K.', Math.round(g.rating) - 1, 'Good kit, parking is a fight on weekdays.']].map((n, k) => ({ by: n[0], stars: Math.min(5, n[1]), text: g.facil.includes(0) || k < 2 ? n[2] : 'Good kit for the price. Bring your own towel.' }));
  g.phone = `+92 42 5550 1${String(20 + i)}`; return g;
});

const ex = (id, name, cat, muscles, load, level, cues) => ({ id, name, cat, muscles, load, level, cues });
export const CATS = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Abs', 'Cardio', 'Full body', 'Functional'];
export const EX = [
  ex('bench', 'Bench press', 'Chest', 'Chest, triceps, front delts', 'bar', 'Intermediate', ['Eyes under the bar, shoulder blades pinched.', 'Lower to mid chest with forearms vertical.', 'Drive your feet and press back towards the rack.']),
  ex('incline', 'Incline dumbbell press', 'Chest', 'Upper chest, shoulders', 'db', 'Beginner', ['Set the bench to about 30 degrees.', 'Lower until the bells are level with your chest.', 'Press up without clashing them together.']),
  ex('pushup', 'Push-up', 'Chest', 'Chest, triceps, core', 'body', 'Beginner', ['Hands just wider than your shoulders.', 'Keep one straight line from head to heel.', 'Chest to a fist above the floor, then push.']),
  ex('deadlift', 'Deadlift', 'Back', 'Hamstrings, glutes, back', 'bar', 'Advanced', ['Bar over mid-foot, shins close.', 'Take the slack out before you pull.', 'Push the floor away and stand tall.']),
  ex('row', 'Barbell row', 'Back', 'Lats, mid back', 'bar', 'Intermediate', ['Hinge until your torso is near 45 degrees.', 'Pull the bar to your lower ribs.', 'Lower it under control.']),
  ex('pulldown', 'Lat pulldown', 'Back', 'Lats, biceps', 'stack', 'Beginner', ['Lock your thighs under the pad.', 'Pull elbows down to your pockets.', 'Let the bar rise until your arms are long.']),
  ex('pullup', 'Pull-up', 'Back', 'Lats, biceps, grip', 'body', 'Advanced', ['Start from a dead hang.', 'Drive elbows down, chest to the bar.', 'Lower for two counts.']),
  ex('ohp', 'Overhead press', 'Shoulders', 'Shoulders, triceps', 'bar', 'Intermediate', ['Squeeze glutes and ribs down.', 'Press around your face, then under the bar.', 'Finish with the bar over mid-foot.']),
  ex('lateral', 'Lateral raise', 'Shoulders', 'Side delts', 'db', 'Beginner', ['Soft elbows, slight lean forward.', 'Lead with the elbows to shoulder height.', 'Lower slower than you lifted.']),
  ex('curl', 'Dumbbell curl', 'Biceps', 'Biceps, forearms', 'db', 'Beginner', ['Elbows stay by your ribs.', 'Turn palms up as you lift.', 'Full stretch at the bottom.']),
  ex('hammer', 'Hammer curl', 'Biceps', 'Brachialis, forearms', 'db', 'Beginner', ['Thumbs up the whole way.', 'No swing from the hips.', 'Pause at the top.']),
  ex('pushdown', 'Cable pushdown', 'Triceps', 'Triceps', 'stack', 'Beginner', ['Pin your elbows to your sides.', 'Push down until arms are straight.', 'Return to 90 degrees, no higher.']),
  ex('dip', 'Dip', 'Triceps', 'Triceps, lower chest', 'body', 'Intermediate', ['Shoulders down, slight forward lean.', 'Lower until upper arms are level.', 'Press to straight arms.']),
  ex('squat', 'Back squat', 'Legs', 'Quads, glutes, core', 'bar', 'Intermediate', ['Brace before you unrack.', 'Sit between your hips, knees over toes.', 'Drive up through the whole foot.']),
  ex('legpress', 'Leg press', 'Legs', 'Quads, glutes', 'stack', 'Beginner', ['Feet hip width, mid platform.', 'Lower until your hips want to roll, then stop.', 'Press without locking hard.']),
  ex('rdl', 'Romanian deadlift', 'Legs', 'Hamstrings, glutes', 'bar', 'Intermediate', ['Soft knees, hips travel back.', 'Bar stays against your thighs.', 'Stop when your back wants to round.']),
  ex('lunge', 'Walking lunge', 'Legs', 'Quads, glutes', 'db', 'Beginner', ['Long step, tall chest.', 'Back knee kisses the floor.', 'Push through the front heel.']),
  ex('plank', 'Plank', 'Abs', 'Core', 'time', 'Beginner', ['Elbows under shoulders.', 'Tuck your ribs and squeeze glutes.', 'Stop when your hips drop.']),
  ex('legraise', 'Hanging leg raise', 'Abs', 'Lower abs, grip', 'body', 'Intermediate', ['Hang still first.', 'Curl your hips up, not just your legs.', 'Lower without swinging.']),
  ex('treadmill', 'Treadmill run', 'Cardio', 'Heart, legs', 'dist', 'Beginner', ['Start at a pace you can talk at.', 'Short, quick steps.', 'Cool down for three minutes.']),
  ex('rower', 'Rowing machine', 'Cardio', 'Heart, back, legs', 'dist', 'Beginner', ['Legs, then hips, then arms.', 'Reverse it on the way back.', 'Aim for power, not stroke rate.']),
  ex('thruster', 'Dumbbell thruster', 'Full body', 'Legs, shoulders, heart', 'db', 'Intermediate', ['Squat with bells on your shoulders.', 'Stand hard and let it carry the press.', 'Breathe at the top.']),
  ex('swing', 'Kettlebell swing', 'Functional', 'Glutes, hamstrings, heart', 'db', 'Intermediate', ['Hike the bell back like a pass.', 'Snap your hips; arms stay loose.', 'Let it float to chest height.']),
  ex('carry', 'Farmer’s carry', 'Functional', 'Grip, core, traps', 'db', 'Beginner', ['Stand tall between the weights.', 'Small, quick steps.', 'Put them down before your grip fails.']),
];
export const exo = id => EX.find(e => e.id === id);
// [exercise, sets, reps, weight]
export const ROUTINES = [
  { id: 'push', name: 'Push day', level: 'Intermediate', mins: 48, by: 'FITVERSE', ex: [['bench', 4, 8, 60], ['ohp', 3, 8, 37.5], ['incline', 3, 10, 20], ['lateral', 3, 15, 8], ['pushdown', 3, 12, 25]] },
  { id: 'pull', name: 'Pull day', level: 'Intermediate', mins: 50, by: 'FITVERSE', ex: [['deadlift', 3, 5, 100], ['row', 4, 8, 55], ['pulldown', 3, 10, 45], ['curl', 3, 12, 12.5], ['hammer', 2, 12, 12.5]] },
  { id: 'legs', name: 'Leg day', level: 'Intermediate', mins: 55, by: 'FITVERSE', ex: [['squat', 4, 6, 82.5], ['rdl', 3, 8, 70], ['legpress', 3, 12, 110], ['lunge', 2, 12, 14], ['legraise', 3, 10, 0]] },
  { id: 'first', name: 'First four weeks', level: 'Beginner', mins: 35, by: 'FITVERSE', ex: [['legpress', 3, 10, 50], ['incline', 3, 10, 10], ['pulldown', 3, 10, 25], ['lateral', 2, 12, 5], ['plank', 3, 30, 0]] },
  { id: 'home', name: 'Two dumbbells, no gym', level: 'Beginner', mins: 28, by: 'FITVERSE', ex: [['thruster', 3, 10, 10], ['pushup', 3, 12, 0], ['lunge', 3, 12, 10], ['curl', 2, 12, 10], ['plank', 3, 40, 0]] },
  { id: 'heavy', name: 'Heavy fives', level: 'Advanced', mins: 70, by: 'FITVERSE', ex: [['squat', 5, 5, 90], ['bench', 5, 5, 67.5], ['deadlift', 1, 5, 115], ['pullup', 3, 6, 0]] },
  { id: 'engine', name: 'Engine builder', level: 'Intermediate', mins: 32, by: 'FITVERSE', ex: [['rower', 1, 12, 2.5], ['swing', 4, 15, 20], ['carry', 3, 40, 24], ['treadmill', 1, 10, 1.6]] },
];
// Best estimated one-rep max per week, oldest first, twelve weeks.
export const HIST = {
  bench: [64, 65.3, 66.7, 66.7, 68, 70, 70, 71.3, 73.1, 74.7, 76, 76], squat: [84, 86, 88, 92, 93.3, 93.3, 96, 98, 98, 101, 104, 105],
  deadlift: [101, 105, 108, 108, 112, 116.7, 116.7, 118, 121, 122.5, 122.5, 126], ohp: [38, 40, 40, 41.8, 42.7, 43.8, 43.8, 45, 46.3, 46.3, 47.5, 47.5], row: [52, 54, 57, 58.7, 60, 62, 63.3, 65, 66.7, 68, 69.7, 69.7],
};
export const VOL = [8.2, 9.1, 7.4, 10.3, 11, 9.8, 12.2, 11.6, 13.1, 12.8, 14.4, 9.6]; // tonnes per week

// USDA FoodData Central, FNDDS survey foods, values per 100 g: [fdcId, name, kcal, protein, carb, fat, fibre, [serving, grams], healthier swap id, why]
export const FOODS = [
  [2705968, 'Chicken breast, grilled, no skin', 176, 29.62, 0, 5.45, 0, ['1 medium breast', 120]],
  [2706039, 'Chicken thigh, grilled, with skin', 243, 22.61, 0, 16.29, 0, ['1 cup, diced', 135], 2705968],
  [2708408, 'White rice, cooked, no fat added', 129, 2.67, 27.99, .28, .4, ['1 cup', 158], 2707425],
  [2708414, 'Brown rice, cooked, no fat added', 123, 2.43, 25.76, 1.11, 1, ['1 cup', 195], 2707425],
  [2707154, 'Egg, boiled or poached', 143, 12.4, .96, 9.96, 0, ['1 egg', 50]],
  [2707159, 'Egg, fried in butter', 182, 11.61, .9, 14.64, 0, ['1 egg', 55], 2707154],
  [2707713, 'Roti (chapati)', 299, 7.85, 46.13, 9.2, 9.7, ['1 medium, 7 inch', 40]],
  [2707613, 'Naan', 311, 11.09, 50.23, 7.28, 5.2, ['1 naan, 10 inch', 177], 2707713],
  [2707715, 'Paratha', 326, 6.36, 45.35, 13.2, 9.6, ['1 paratha', 70], 2707713],
  [2707714, 'Puri', 409, 6.84, 39.23, 24.94, 3.5, ['1 puri', 36], 2707713],
  [2706538, 'Chicken biryani', 104, 7.15, 13.55, 2.38, 1.1, ['1 cup', 196]],
  [2708985, 'Vegetable biryani', 109, 1.93, 17.91, 3.2, 1.2, ['1 cup', 172], 2706538],
  [2706490, 'Meat biryani', 145, 8.5, 12.19, 6.79, 1, ['1 cup', 196], 2706538],
  [2708730, 'Samosa', 310, 5.14, 33.16, 17.47, 1.8, ['1 large', 100], 2707416],
  [2707425, 'Lentils (daal), cooked, no fat added', 115, 8.97, 20.01, .38, 7.9, ['1 cup', 180]],
  [2707424, 'Lentils (daal), cooked with fat', 166, 8.38, 18.71, 6.86, 7.3, ['1 cup', 185], 2707425],
  [2707416, 'Chickpeas, cooked, no fat added', 163, 8.81, 27.26, 2.58, 7.6, ['1 cup', 180]],
  [2707415, 'Chickpeas, cooked with fat', 211, 8.23, 25.48, 8.91, 7.1, ['1 cup', 185], 2707416],
].map(([id, name, k, p, c, f, fi, s, swap]) => ({ id, name, k, p, c, f, fi, serve: s[0], g: s[1], swap }));
export const food = id => FOODS.find(f => f.id === id);

export const CREWS = { me: { name: 'Canal Crew', short: 'You' }, a: { name: 'Mall Road Runners', short: 'Runners' }, b: { name: 'Cantt Iron', short: 'Cantt' }, c: { name: 'Night Shift', short: 'Night' } };
export const PEOPLE = [['Bilal Aftab', 9120, 31], ['Sana Mir', 8740, 44], ['Usman Dar', 7980, 12], ['Hira Javed', 7410, 27], ['Ahmed Raza', 6890, 9], ['Mahnoor Ali', 6240, 18], ['Fahad Iqbal', 5870, 6], ['Ayesha Noor', 5310, 21], ['Zain Butt', 4760, 4]];
export const FEED = [
  { id: 'f1', who: 'Sana Mir', when: '25 min ago', what: 'pulled 120 kg', detail: 'Deadlift personal record, up 5 kg since October.', big: '120', unit: 'kg', reps: 41, notes: [['Hira Javed', 'That lockout was clean.']] },
  { id: 'f2', who: 'Bilal Aftab', when: '1 h ago', what: 'captured Shah Jamal', detail: 'Mall Road Runners now hold the whole north bank.', zone: 1, reps: 18, notes: [] },
  { id: 'f3', who: 'Hira Javed', when: '3 h ago', what: 'finished 30 days straight', detail: 'Earned the Unbroken badge.', big: '30', unit: 'days', reps: 77, notes: [['Zain Butt', 'I lasted four.'], ['Sana Mir', 'Machine.']] },
  { id: 'f4', who: 'Usman Dar', when: 'Yesterday', what: 'shared Leg day', detail: 'Four squat sets, five exercises, 55 minutes.', routine: 'legs', reps: 9, notes: [] },
];
// unit, target, days left, reward points, your progress, others as [name, progress]
export const CHALLENGES = [
  { id: 'c1', name: 'Seven days up', kind: 'Seven-day', unit: 'days', target: 7, left: 2, reward: 150, me: 5, joined: 1, lanes: [['Hira Javed', 6], ['Zain Butt', 3], ['Fahad Iqbal', 5]] },
  { id: 'c2', name: 'Winter tonnage', kind: 'Strength', unit: 'tonnes', target: 50, left: 6, reward: 400, me: 37.2, joined: 1, lanes: [['Sana Mir', 44.1], ['Bilal Aftab', 39.8], ['Ahmed Raza', 28.4]] },
  { id: 'c3', name: 'Thirty-day unbroken', kind: 'Consistency', unit: 'days', target: 30, left: 19, reward: 600, me: 0, joined: 0, lanes: [['Hira Javed', 11], ['Ayesha Noor', 10], ['Usman Dar', 7]] },
  { id: 'c4', name: 'Hundred kilometre month', kind: 'Cardio', unit: 'km', target: 100, left: 6, reward: 500, me: 0, joined: 0, lanes: [['Fahad Iqbal', 81], ['Mahnoor Ali', 74], ['Bilal Aftab', 52]] },
  { id: 'c5', name: 'Canal Crew vs Night Shift', kind: 'Team', unit: 'zones', target: 20, left: 4, reward: 300, me: 0, joined: 0, team: 1, lanes: [['Night Shift', 14], ['Canal Crew', 11]] },
  { id: 'c6', name: 'Twelve check-ins', kind: 'Attendance', unit: 'visits', target: 12, left: 6, reward: 250, me: 0, joined: 0, lanes: [['Ayesha Noor', 11], ['Ahmed Raza', 8], ['Zain Butt', 2]] },
];
export const GROUPS = [['Canal Crew', 48, 'Your territory crew'], ['Gulberg lifters', 312, 'Barbell talk and form checks'], ['Women who deadlift', 186, 'Women only'], ['6 am people', 94, 'Accountability before sunrise']];
export const BADGES = [['First strike', 'Log your first set', 1], ['Twenty days up', 'Reach a 20-day streak', 1], ['Landowner', 'Hold five zones', 1], ['Plate club', 'Bench 60 kg', 1], ['Passport stamped', 'Visit three partner gyms', 1], ['Counterpunch', 'Win back a lost zone', 0], ['Unbroken', 'Reach 30 days', 0], ['Ten tonne week', 'Lift 10,000 kg in a week', 1], ['City block', 'Hold fifteen zones', 0]];
export const PLANS = [
  { id: 'basic', name: 'Basic', price: 4900, visits: 8, tier: 1, text: 'Eight visits a month at neighbourhood gyms.' },
  { id: 'premium', name: 'Premium', price: 8900, visits: 18, tier: 2, text: 'Eighteen visits, including the larger clubs.' },
  { id: 'unlimited', name: 'Unlimited', price: 14900, visits: 31, tier: 3, text: 'Every partner gym, up to one visit a day, subject to each gym’s access rules.' },
];
export const TRAINERS = [
  { id: 'mariam', name: 'Mariam Qureshi', spec: ['Strength', 'Beginners'], yrs: 7, price: 3500, rating: 4.9, n: 83, at: ['studio-noor', 'daylight'], who: 'Women only', certs: ['Strength coaching certificate', 'First aid'], bio: 'Teaches barbell basics to people who are nervous about barbells.' },
  { id: 'danish', name: 'Danish Lodhi', spec: ['Strength', 'Powerlifting'], yrs: 11, price: 5000, rating: 4.8, n: 127, at: ['iron-hall', 'the-cage'], who: 'Everyone', certs: ['Powerlifting coach', 'Sports massage'], bio: 'Meet prep, plateaus and honest video feedback.' },
  { id: 'nida', name: 'Nida Farooqi', spec: ['Weight loss', 'Nutrition'], yrs: 5, price: 3000, rating: 4.7, n: 56, at: ['canal-strength', 'daylight'], who: 'Everyone', certs: ['Personal training certificate', 'Nutrition coaching'], bio: 'Slow, boring, permanent fat loss.' },
  { id: 'saad', name: 'Saad Mahmood', spec: ['Mobility', 'Athletic'], yrs: 9, price: 4200, rating: 4.6, n: 64, at: ['still-movement', 'phase-five'], who: 'Everyone', certs: ['Movement coaching', 'Athletics level 2'], bio: 'Gets desk workers squatting to depth again.' },
  { id: 'taimur', name: 'Taimur Beg', spec: ['Boxing', 'Weight loss'], yrs: 14, price: 2800, rating: 4.8, n: 142, at: ['anarkali-akhara', 'saddar-works'], who: 'Men only', certs: ['Boxing coach', 'First aid'], bio: 'Rounds, rope and rhythm. Bring water.' },
];
export const REWARDS = [['r1', 'One free day pass', 'Any Basic partner gym', 400], ['r2', '15% off whey protein', 'Supplement partner', 900], ['r3', 'Free trainer session', 'First booking with a new trainer', 1500], ['r4', '10% off next Passport renewal', 'Any plan', 1800], ['r5', 'Lifting belt, half price', 'Equipment partner', 3200]];
export const DEVICES = [['Apple Health', 'iPhone and Apple Watch'], ['Health Connect', 'Android and Wear OS'], ['Garmin Connect', 'Watches and bike computers'], ['Strava', 'Runs and rides']];
