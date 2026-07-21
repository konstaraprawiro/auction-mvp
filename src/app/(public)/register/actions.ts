'use server';

import { signIn } from '@/auth';
import { registerUser } from '@/server/auth/service';
import { registerSchema } from '@/server/validation/auth';

export type RegisterActionState = {
  error?: string;
};

export async function registerAction(_prevState: RegisterActionState, formData: FormData): Promise<RegisterActionState> {
  const parsed = registerSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (!parsed.success) {
    return { error: 'Data registrasi tidak valid.' };
  }

  try {
    await registerUser(parsed.data);

    await signIn('credentials', {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: '/auctions',
    });

    return {};
  } catch (error) {
    if (error instanceof Error) {
      return { error: error.message };
    }

    return { error: 'Registrasi gagal.' };
  }
}
