import { id, newRoutine, newSection, newActivity } from '../core/model.js'

function exercise(id, name, category, muscles, equipment, description, instructions, alternatives = []) {
  return { id, name, category, muscles, equipment, description, instructions, alternatives, difficulty: 'Beginner', images: [`/media/${id}-start.png`, `/media/${id}-end.png`] }
}
export const library = [
  exercise('squat', 'Bodyweight squat', 'Strength', ['Legs', 'Glutes'], ['None'], 'A squat using your own body weight.', ['Stand with feet comfortably apart.', 'Bend your hips and knees together to lower.', 'Press through your feet to stand tall.'], ['Reverse lunge']),
  exercise('pushup', 'Push-up', 'Strength', ['Chest', 'Arms', 'Core'], ['None'], 'A floor press using your own body weight.', ['Start with hands below your shoulders and legs extended.', 'Bend your elbows to lower your chest.', 'Press back to your starting position.'], ['Incline push-up']),
  exercise('plank', 'Forearm plank', 'Strength', ['Core', 'Shoulders'], ['None'], 'A timed hold supported on your forearms and toes.', ['Place elbows under your shoulders.', 'Extend your legs and maintain a steady torso.', 'Breathe normally throughout the hold.'], ['Dead bug']),
  exercise('lunge', 'Reverse lunge', 'Strength', ['Legs', 'Glutes'], ['None'], 'A step-back lunge performed one side at a time.', ['Step back with one foot.', 'Bend both knees and lower toward the floor.', 'Press through the front foot and return to standing.'], ['Bodyweight squat']),
  exercise('bridge', 'Glute bridge', 'Strength', ['Glutes', 'Legs'], ['Mat'], 'A hip lift from a supine position.', ['Lie on your back with knees bent and feet planted.', 'Lift your hips while keeping your upper back on the floor.', 'Lower under control.']),
  exercise('walk', 'Brisk walk', 'Cardio', ['Legs'], ['None'], 'Walk at a steady, comfortable pace.', ['Stand tall with shoulders relaxed.', 'Take even steps and let your arms swing naturally.', 'Maintain your chosen pace or distance.']),
  exercise('rotation', 'Standing rotation', 'Mobility', ['Core', 'Back'], ['None'], 'A gentle standing rotation through the upper body.', ['Stand with feet about hip width apart.', 'Turn your chest to one side within a comfortable range.', 'Return to center and repeat on the other side.']),
  exercise('calf', 'Calf raise', 'Strength', ['Legs'], ['None'], 'A standing heel lift.', ['Stand with your feet comfortably apart.', 'Lift both heels while keeping your weight centered.', 'Lower your heels with control.']),
]
const recommendations = {
  squat: { mode: 'reps', target: { reps: 12 } },
  pushup: { mode: 'reps', target: { reps: 8 } },
  plank: { mode: 'duration', target: { seconds: 30 } },
  bridge: { mode: 'reps', target: { reps: 10 } },
  walk: { mode: 'duration', target: { seconds: 60 } },
  rotation: { mode: 'reps', target: { reps: 8 } },
  calf: { mode: 'reps', target: { reps: 12 } },
}

export function recommendedActivity(exercise, system) {
  const recommendation = Object.hasOwn(recommendations, exercise.id) ? recommendations[exercise.id] : null
  const activity = newActivity(exercise, recommendation?.mode, system)
  if (recommendation) activity.sets[0] = { ...activity.sets[0], ...recommendation.target }
  return activity
}

function entry(index, count, target) {
  const activity = recommendedActivity(library[index])
  const set = { ...activity.sets[0], ...target }
  return { ...activity, sets: [set, ...Array.from({ length: count - 1 }, () => ({ ...set, id: id() }))] }
}
export const templates = [
  {
    id: 'full-body', name: 'Full Body Essentials', category: 'Strength', cover: '/media/training-studio.jpg',
    description: 'A balanced, no-equipment session for your whole body.',
    make: () => [
      { ...newSection('Get moving'), activities: [entry(5, 1)] },
      { ...newSection('Strength work'), activities: [entry(0, 3), entry(1, 3), entry(2, 2)] },
    ],
  },
  {
    id: 'mobility', name: 'Everyday Mobility', category: 'Mobility', cover: '',
    description: 'A short sequence to move through a comfortable range.',
    make: () => [{ ...newSection('Mobility flow'), rounds: 2, activities: [entry(6, 1), entry(4, 1), entry(7, 1)] }],
  },
  {
    id: 'walking', name: 'Walking Intervals', category: 'Cardio', cover: '',
    description: 'Alternate a timed brisk walk with a recovery interval.',
    make: () => [{ ...newSection('Walking intervals'), rounds: 4, restRound: 45, activities: [entry(5, 1, { seconds: 120 })] }],
  },
]
export function fromTemplate(template) {
  return { ...newRoutine(), name: template.name, description: template.description, cover: template.cover, sections: template.make(), source: template.id }
}
