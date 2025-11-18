import { Request, Response } from 'express';
import { clerkClient, StrictAuthProp } from '@clerk/clerk-sdk-node';
import User from '../models/User';

type AuthedRequest = Request & StrictAuthProp;

export const register = async (req: Request, res: Response) => {
  try {
    const { email, password, username, name, ...profile } = req.body;

    const clerkUser = await clerkClient.users.createUser({
      emailAddress: [email],
      password,
      username,
      firstName: name
    });

    const user = await User.create({
      clerkUserId: clerkUser.id,
      email,
      username,
      name,
      favoriteGenres: profile.favoriteGenres ?? [],
      ...profile
    });

    return res.status(201).json(user);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Clerk registration failed', code: 'CLERK_REGISTER_FAILED' });
  }
};

export const getProfile = async (req: AuthedRequest, res: Response) => {
  try {
    const user = await User.findOne({ clerkUserId: req.auth.userId });
    if (!user) {
      return res.status(404).json({ message: 'Profile not found', code: 'PROFILE_NOT_FOUND' });
    }
    return res.json(user);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Profile lookup failed', code: 'PROFILE_LOOKUP_FAILED' });
  }
};

export const upsertProfile = async (req: AuthedRequest, res: Response) => {
  try {
    const clerkUser = await clerkClient.users.getUser(req.auth.userId);
    const emailFromClerk = clerkUser.emailAddresses?.[0]?.emailAddress;

    const user = await User.findOneAndUpdate(
      { clerkUserId: req.auth.userId },
      {
        clerkUserId: req.auth.userId,
        email: req.body.email ?? emailFromClerk,
        ...req.body
      },
      { upsert: true, new: true }
    );
    return res.json(user);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Profile update failed', code: 'PROFILE_UPDATE_FAILED' });
  }
};