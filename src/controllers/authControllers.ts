import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import * as dotenv from 'dotenv';
dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is missing');
}

export const register = async (req: Request, res: Response) => {
  try {
    const {
      email,
      name,
      username,
      password,
      role,
      gender,
      favoriteGenres = [],
      nationality,
      telephone,
      dateOfBirth
    } = req.body;

    const existing = await User.findOne({ $or: [{ email }, { username }] });
    if (existing) {
      return res.status(409).json({ message: 'Email or username already in use' });
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({
      email,
      name,
      username,
      password: hashed,
      role,
      gender,
      favoriteGenres,
      nationality,
      telephone,
      dateOfBirth
    });

    return res.status(201).json({
      id: user.id,
      email: user.email,
      username: user.username,
      name: user.name,
      role: user.role,
      gender: user.gender,
      favoriteGenres: user.favoriteGenres,
      nationality: user.nationality,
      telephone: user.telephone,
      dateOfBirth: user.dateOfBirth
    });
  } catch (error) {
    return res.status(500).json({ message: 'Registration failed' });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { emailOrUsername, password } = req.body;

    const user = await User.findOne({
      $or: [{ email: emailOrUsername }, { username: emailOrUsername }]
    });

    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: '1h' });

    return res.status(200).json({
      token,
      profile: {
        id: user.id,
        email: user.email,
        username: user.username,
        name: user.name,
        role: user.role
      }
    });
  } catch (error) {
    return res.status(500).json({ message: 'Login failed' });
  }
};