import { NextResponse } from 'next/server';
import { supabaseServerClient } from '@/lib/supabase-server-client';

const API_BASE_URL = process.env.BACKEND_API_URL ?? 'http://localhost:3001';

export async function GET() {
  try {
    const supabase = supabaseServerClient();
    const {
      data: { session }
    } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const response = await fetch(`${API_BASE_URL}/api/v1/dashboard/voice/sessions`, {
      headers: {
        'x-user-id': session.user.id,
        'x-user-email': session.user.email ?? ''
      },
      cache: 'no-store'
    });

    const payload = await response.json();
    return NextResponse.json(payload, { status: response.status });
  } catch (error) {
    console.error('Failed to load voice sessions', error);
    return NextResponse.json({ error: 'Failed to load voice sessions' }, { status: 500 });
  }
}
