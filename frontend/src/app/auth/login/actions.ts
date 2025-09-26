'use server';

import { cookies } from 'next/headers';

export async function setAccessCookie(token: string) {
  cookies().set('access', token, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: 60 * 60 * 24
  });
}
