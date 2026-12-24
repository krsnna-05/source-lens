import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { authLimiter } from '../middleware/rate-limit.middleware';

const router = Router();

router.use(authLimiter);

router.get('/github/login', authController.githubLogin);
router.post('/github/callback', authController.githubCallback);
router.post('/logout', authController.logout);
router.post('/refresh', authController.refresh);

export default router;
