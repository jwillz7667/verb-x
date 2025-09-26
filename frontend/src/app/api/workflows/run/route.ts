import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { supabaseServerClient } from '@/lib/supabase-server-client';

const API_BASE_URL = process.env.BACKEND_API_URL ?? 'http://localhost:3001';

export async function POST(request: NextRequest) {
  try {
    const supabase = supabaseServerClient();
    const {
      data: { session }
    } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();

    const response = await fetch(`${API_BASE_URL}/api/v1/dashboard/workflows/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': session.user.id,
        'x-user-email': session.user.email ?? ''
      },
      body: JSON.stringify(body)
    });

    const payload = await response.json();
    return NextResponse.json(payload, { status: response.status });
  } catch (error) {
    console.error('Failed to execute workflow', error);
    return NextResponse.json({ error: 'Failed to execute workflow' }, { status: 500 });
  }
}
