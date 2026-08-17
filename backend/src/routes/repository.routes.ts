import { Router } from 'express';
import * as repositoryController from '../controllers/repository.controller';
import * as retrievalController from '../controllers/retrieval.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.use(requireAuth);

router.get('/github', repositoryController.listGithubRepos);
router.get('/github/lookup', repositoryController.lookupGithubRepo);
router.post('/', repositoryController.addRepository);
router.get('/', repositoryController.listRepositories);
router.delete('/:id', repositoryController.removeRepository);
router.post('/:id/search', retrievalController.searchRepository);

export default router;
