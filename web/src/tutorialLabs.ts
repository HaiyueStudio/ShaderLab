import { createProject } from './model.js';
import { makeTutorialProject } from '../../shared/dist/domain/tutorials/tutorialLabs.js';
export { TUTORIAL_LABS, type LessonPass } from '../../shared/dist/domain/tutorials/tutorialLabs.js';
export const tutorialProject = (id: string) => makeTutorialProject(id, createProject);
