import { Router } from 'express';
import * as repositoryController from '../controllers/repository.controller';
import * as retrievalController from '../controllers/retrieval.controller';
import * as chatController from '../controllers/chat.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { heavyLimiter, importLimiter } from '../middleware/rate-limit.middleware';

const router = Router();

router.use(requireAuth);

router.get('/github', repositoryController.listGithubRepos);
router.get('/github/lookup', repositoryController.lookupGithubRepo);
router.post('/', importLimiter, repositoryController.addRepository);
router.get('/', repositoryController.listRepositories);
router.delete('/:id', repositoryController.removeRepository);
router.post('/:id/search', heavyLimiter, retrievalController.searchRepository);
router.post('/:id/chat', heavyLimiter, chatController.chatWithRepository);

export default router;
