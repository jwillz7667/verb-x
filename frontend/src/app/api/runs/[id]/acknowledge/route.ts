import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { supabaseServerClient } from '@/lib/supabase-server-client';

const API_BASE_URL = process.env.BACKEND_API_URL ?? 'http://localhost:3001';

export async function POST(_request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const supabase = supabaseServerClient();
    const {
      data: { session }
    } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const response = await fetch(`${API_BASE_URL}/api/v1/dashboard/runs/${params.id}/acknowledge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': session.user.id,
        'x-user-email': session.user.email ?? ''
      },
      body: JSON.stringify({})
    });

    const payload = await response.json();
    return NextResponse.json(payload, { status: response.status });
  } catch (error) {
    console.error('Failed to acknowledge run', error);
    return NextResponse.json({ error: 'Failed to acknowledge run' }, { status: 500 });
  }
}
