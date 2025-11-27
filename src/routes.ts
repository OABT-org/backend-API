import { Router } from 'express';

const router = Router();

router.get('/', (_req, res) => {
  res.status(200).json({ message: 'Own A Book API – see /docs for usage' });
});

export default router;