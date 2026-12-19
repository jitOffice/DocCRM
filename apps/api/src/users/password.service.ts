import { Injectable } from '@nestjs/common';
import { Algorithm, hash, verify } from '@node-rs/argon2';

const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

@Injectable()
export class PasswordService {
  private dummyHashPromise: Promise<string> | null = null;

  async hash(password: string): Promise<string> {
    return hash(password, ARGON2_OPTIONS);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password, { algorithm: Algorithm.Argon2id });
    } catch {
      return false;
    }
  }

  async verifyDummy(password: string): Promise<boolean> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = this.hash('doccrm-timing-equalizer-password');
    }

    const dummyHash = await this.dummyHashPromise;
    await this.verify(dummyHash, password);
    return false;
  }
}
