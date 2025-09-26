'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import io from 'socket.io-client';
import useSWR from 'swr';
import { useForm, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Dialog } from '@/components/ui/dialog';
import { Select, SelectOption } from '@/components/ui/select';
import { useSupabase } from '@/components/supabase-provider';

interface AgentSummary {
  id: string;
  name: string;
  model?: string | null;
}

interface VoiceSessionRow {
  id: string;
  agentId: string;
  phoneNumber: string;
  status: 'active' | 'ended' | 'queued';
  createdAt: string;
  callSid?: string | null;
}

interface ToolApprovalPayload {
  approvalId: string;
  toolName?: string;
  rawItem?: unknown;
}

interface TwilioConfigResponse {
  hasConfig: boolean;
  sidHint?: string | null;
  phone?: string | null;
  updatedAt?: string | null;
}

const twilioFormSchema = z.object({
  sid: z.string().min(1, 'SID is required'),
  token: z.string().min(1, 'Token is required'),
  phone: z.string().min(1, 'Phone number is required'),
  passphrase: z.string().min(6, 'Passphrase must be at least 6 characters')
});

type TwilioFormValues = z.infer<typeof twilioFormSchema>;

type TranscriptEntry = {
  speaker: 'agent' | 'caller';
  text: string;
  timestamp: number;
};

const fetcher = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error('Failed to fetch data');
  }
  return response.json();
};

const AUTH_TAG_LENGTH = 16;
const PBKDF2_ITERATIONS = 100_000;

export default function VoicePage() {
  const { session, supabase } = useSupabase();
  const queryClient = useQueryClient();

  const [socket, setSocket] = useState<Socket | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioQueueRef = useRef<ArrayBuffer[]>([]);
  const playingRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [approvalRequest, setApprovalRequest] = useState<ToolApprovalPayload | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [testDialNumber, setTestDialNumber] = useState('');

  const { data: agents = [] } = useQuery<AgentSummary[]>({
    queryKey: ['agents'],
    queryFn: async () => {
      const response = await fetch('/api/agents', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error('Failed to load agents');
      }
      return response.json();
    }
  });

  const {
    data: sessions = [],
    isLoading: sessionsLoading,
    mutate: mutateSessions
  } = useSWR<VoiceSessionRow[]>('/api/voice/sessions', fetcher, {
    refreshInterval: 15_000
  });

  const {
    data: twilioConfig,
    mutate: mutateTwilioConfig
  } = useSWR<TwilioConfigResponse>('/api/voice/twilio', fetcher, {
    refreshInterval: 60_000
  });

  const formMethods = useForm<TwilioFormValues>({
    resolver: zodResolver(twilioFormSchema),
    defaultValues: {
      sid: '',
      token: '',
      phone: '',
      passphrase: ''
    }
  });

  useEffect(() => {
    if (!selectedAgentId && agents.length > 0) {
      setSelectedAgentId(agents[0].id);
    }
  }, [agents, selectedAgentId]);

  useEffect(() => {
    if (twilioConfig?.phone && !formMethods.formState.isDirty) {
      formMethods.setValue('phone', twilioConfig.phone, { shouldDirty: false });
    }
  }, [formMethods, twilioConfig?.phone]);

  const transcriptText = useMemo(() => {
    return transcript
      .map((entry) => {
        const prefix = entry.speaker === 'agent' ? 'Agent' : 'Caller';
        const time = new Date(entry.timestamp).toLocaleTimeString();
        return `[${time}] ${prefix}: ${entry.text}`;
      })
      .join('\n');
  }, [transcript]);

  useEffect(() => {
    const channel = supabase
      .channel('agents:*')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agents' }, () => {
        queryClient.invalidateQueries({ queryKey: ['agents'] });
      });

    channel.subscribe().catch((error) => console.error('Realtime subscribe failed', error));

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient, supabase]);

  const ensureAudioContext = useCallback(async () => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    if (audioContextRef.current.state === 'suspended') {
      await audioContextRef.current.resume();
    }
    return audioContextRef.current;
  }, []);

  const toBase64 = (buffer: Uint8Array) => {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < buffer.length; i += chunkSize) {
      const chunk = buffer.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...chunk);
    }
    return btoa(binary);
  };

  const encryptCredentials = useCallback(
    async (payload: string, passphrase: string) => {
      if (!globalThis.crypto?.subtle) {
        throw new Error('Web Crypto API is not available in this environment.');
      }

      const encoder = new TextEncoder();
      const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const keyMaterial = await globalThis.crypto.subtle.importKey(
        'raw',
        encoder.encode(passphrase),
        'PBKDF2',
        false,
        ['deriveKey']
      );
      const derivedKey = await globalThis.crypto.subtle.deriveKey(
        {
          name: 'PBKDF2',
          salt,
          iterations: PBKDF2_ITERATIONS,
          hash: 'SHA-256'
        },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt']
      );

      const ciphertextBuffer = await globalThis.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        derivedKey,
        encoder.encode(payload)
      );

      const bytes = new Uint8Array(ciphertextBuffer);
      const tag = bytes.slice(bytes.length - AUTH_TAG_LENGTH);
      const ciphertext = bytes.slice(0, bytes.length - AUTH_TAG_LENGTH);

      return {
        salt: toBase64(salt),
        iterations: PBKDF2_ITERATIONS,
        iv: toBase64(iv),
        ciphertext: toBase64(ciphertext),
        tag: toBase64(tag)
      };
    },
    []
  );

  const flushAudioQueue = useCallback(async () => {
    if (playingRef.current) {
      return;
    }

    const queue = audioQueueRef.current;
    if (queue.length === 0) {
      return;
    }

    playingRef.current = true;
    try {
      const audioContext = await ensureAudioContext();
      while (queue.length > 0) {
        const chunk = queue.shift();
        if (!chunk) {
          continue;
        }
        const arrayBuffer = chunk.slice(0);
        const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
        const source = audioContext.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(audioContext.destination);
        await new Promise<void>((resolve) => {
          source.onended = () => resolve();
          source.start(0);
        });
      }
    } catch (error) {
      console.error('Audio playback error', error);
    } finally {
      playingRef.current = false;
    }
  }, [ensureAudioContext]);

  const handleAudioChunk = useCallback(
    (chunk: unknown) => {
      if (!chunk) {
        return;
      }

      let arrayBuffer: ArrayBuffer | null = null;
      if (chunk instanceof ArrayBuffer) {
        arrayBuffer = chunk;
      } else if (typeof chunk === 'string') {
        const binary = atob(chunk);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        arrayBuffer = bytes.buffer;
      } else if (typeof chunk === 'object' && chunk && 'data' in chunk) {
        const data = (chunk as { data: number[] }).data;
        arrayBuffer = new Uint8Array(data).buffer;
      }

      if (!arrayBuffer) {
        return;
      }

      audioQueueRef.current.push(arrayBuffer);
      void flushAudioQueue();
    },
    [flushAudioQueue]
  );

  useEffect(() => {
    if (!session?.access_token) {
      return undefined;
    }

    const socketInstance = io('/ws/voice', {
      transports: ['websocket'],
      auth: {
        token: session.access_token
      }
    });

    socketRef.current = socketInstance;
    setSocket(socketInstance);

    socketInstance.on('connect', () => {
      console.debug('Voice socket connected');
    });

    socketInstance.on('disconnect', () => {
      console.debug('Voice socket disconnected');
      setSocket(null);
    });

    socketInstance.on('transcript_update', (update: { transcript?: string; speaker?: 'agent' | 'caller' }) => {
      const message = update.transcript ?? '';
      if (!message) {
        return;
      }
      setTranscript((previous) => [
        ...previous,
        {
          speaker: update.speaker ?? 'agent',
          text: message,
          timestamp: Date.now()
        }
      ]);
    });

    socketInstance.on('audio_chunk', handleAudioChunk);

    socketInstance.on('tool_approval_requested', (payload: ToolApprovalPayload) => {
      setApprovalRequest(payload);
    });

    socketInstance.on('session_complete', () => {
      mutateSessions().catch((error) => console.error('Failed to refresh sessions', error));
    });

    return () => {
      socketInstance.removeAllListeners();
      socketInstance.disconnect();
      socketRef.current = null;
      setSocket(null);
    };
  }, [handleAudioChunk, mutateSessions, session?.access_token]);

  useEffect(() => {
    return () => {
      mediaRecorderRef.current?.stop();
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      audioContextRef.current?.close().catch(() => undefined);
    };
  }, []);

  const handleTwilioSubmit = formMethods.handleSubmit(async (values) => {
    try {
      const envelope = await encryptCredentials(
        JSON.stringify({ sid: values.sid, token: values.token, phone: values.phone }),
        values.passphrase
      );

      const response = await fetch('/api/voice/twilio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credentials: envelope, passphrase: values.passphrase })
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Failed to store Twilio credentials' }));
        throw new Error(error.error ?? 'Failed to store Twilio credentials');
      }

      formMethods.reset({ sid: '', token: '', phone: values.phone, passphrase: '' });
      await mutateTwilioConfig();
    } catch (error) {
      console.error('Twilio save failed', error);
      formMethods.setError('root', {
        type: 'manual',
        message: error instanceof Error ? error.message : 'Unable to store credentials'
      });
    }
  });

  const handleStartSession = useCallback(() => {
    if (!socketRef.current || !selectedAgentId || !testDialNumber) {
      return;
    }

    socketRef.current.emit('startSession', {
      agentId: selectedAgentId,
      phone: testDialNumber
    });
  }, [selectedAgentId, testDialNumber]);

  const handleInterrupt = useCallback(() => {
    socketRef.current?.emit('interrupt');
  }, []);

  const handleApproval = useCallback(
    (approved: boolean) => {
      if (!socketRef.current || !approvalRequest) {
        return;
      }
      socketRef.current.emit('approve_response', {
        approvalId: approvalRequest.approvalId,
        approved
      });
      setApprovalRequest(null);
    },
    [approvalRequest]
  );

  const toggleRecording = useCallback(async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      setIsRecording(false);
      return;
    }

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = mediaStream;
      const recorder = new MediaRecorder(mediaStream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = async (event) => {
        if (!socketRef.current || !event.data.size) {
          return;
        }
        const arrayBuffer = await event.data.arrayBuffer();
        socketRef.current.emit('audio', arrayBuffer);
      };

      recorder.start(250);
      setIsRecording(true);
    } catch (error) {
      console.error('Microphone capture failed', error);
    }
  }, [isRecording]);

  return (
    <main
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(320px, 360px) 1fr',
        gap: '1.5rem',
        padding: '2rem'
      }}
    >
      <FormProvider {...formMethods}>
        <form
          onSubmit={handleTwilioSubmit}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem'
          }}
        >
          <Card style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <header>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Twilio Configuration</h2>
              <p style={{ color: '#64748b', fontSize: '0.9rem' }}>
                Securely store Twilio credentials to enable realtime voice routing.
              </p>
              {twilioConfig?.hasConfig ? (
                <span style={{ color: '#16a34a', fontSize: '0.85rem' }}>
                  Connected · {twilioConfig.sidHint ? `SID ${twilioConfig.sidHint}` : 'credentials stored'}
                </span>
              ) : (
                <span style={{ color: '#fb923c', fontSize: '0.85rem' }}>No credentials stored</span>
              )}
            </header>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <span style={{ fontWeight: 600 }}>Account SID</span>
              <Input placeholder="ACXXXXXXXXXXXXXXXX" {...formMethods.register('sid')} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <span style={{ fontWeight: 600 }}>Auth Token</span>
              <Input placeholder="••••••••" type="password" autoComplete="off" {...formMethods.register('token')} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <span style={{ fontWeight: 600 }}>Twilio Phone Number</span>
              <Input placeholder="+15551234567" {...formMethods.register('phone')} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <span style={{ fontWeight: 600 }}>Encryption Passphrase</span>
              <Input placeholder="Passphrase" type="password" autoComplete="new-password" {...formMethods.register('passphrase')} />
            </label>
            {formMethods.formState.errors.root?.message ? (
              <span style={{ color: '#b91c1c', fontSize: '0.9rem' }}>
                {formMethods.formState.errors.root.message}
              </span>
            ) : null}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '0.75rem',
                marginTop: '0.5rem'
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <span style={{ fontWeight: 600 }}>Agent</span>
                <Select value={selectedAgentId} onChange={(event) => setSelectedAgentId(event.target.value)}>
                  {agents.map((agent) => (
                    <SelectOption key={agent.id} value={agent.id}>
                      {agent.name}
                    </SelectOption>
                  ))}
                </Select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <span style={{ fontWeight: 600 }}>Destination Number</span>
                <Input
                  placeholder="Customer number"
                  value={testDialNumber}
                  onChange={(event) => setTestDialNumber(event.target.value)}
                />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
              <Button type="submit">Save Credentials</Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleStartSession}
                disabled={!socket || !selectedAgentId || !testDialNumber}
              >
                Test Call
              </Button>
            </div>
          </Card>
        </form>
      </FormProvider>

      <section style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <Card style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Active Sessions</h2>
              <p style={{ color: '#94a3b8', fontSize: '0.9rem' }}>
                Monitor realtime voice sessions and initiate manual handoffs.
              </p>
            </div>
            <Button type="button" variant="outline" onClick={() => mutateSessions()} disabled={sessionsLoading}>
              Refresh
            </Button>
          </header>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '560px' }}>
              <thead style={{ backgroundColor: '#f1f5f9' }}>
                <tr>
                  <th style={{ textAlign: 'left', padding: '0.75rem 1rem' }}>Session</th>
                  <th style={{ textAlign: 'left', padding: '0.75rem 1rem' }}>Agent</th>
                  <th style={{ textAlign: 'left', padding: '0.75rem 1rem' }}>Phone</th>
                  <th style={{ textAlign: 'left', padding: '0.75rem 1rem' }}>Status</th>
                  <th style={{ textAlign: 'left', padding: '0.75rem 1rem' }}>Started</th>
                </tr>
              </thead>
              <tbody>
                {sessionsLoading ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '1rem', textAlign: 'center', color: '#64748b' }}>
                      Loading sessions…
                    </td>
                  </tr>
                ) : sessions.length > 0 ? (
                  sessions.map((sessionRow) => (
                    <tr key={sessionRow.id} style={{ borderTop: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '0.75rem 1rem' }}>{sessionRow.id}</td>
                      <td style={{ padding: '0.75rem 1rem' }}>{sessionRow.agentId}</td>
                      <td style={{ padding: '0.75rem 1rem' }}>{sessionRow.phoneNumber}</td>
                      <td style={{ padding: '0.75rem 1rem', textTransform: 'capitalize' }}>{sessionRow.status}</td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        {new Date(sessionRow.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} style={{ padding: '1rem', textAlign: 'center', color: '#94a3b8' }}>
                      No voice sessions yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 180px', gap: '1rem' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <header>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Transcript</h2>
              <p style={{ color: '#94a3b8', fontSize: '0.9rem' }}>
                Live updates stream here as the session progresses.
              </p>
            </header>
            <Textarea rows={10} value={transcriptText} readOnly style={{ resize: 'vertical', minHeight: '260px' }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', justifyContent: 'space-between' }}>
            <Button type="button" onClick={toggleRecording}>
              {isRecording ? 'Stop Recording' : 'Record & Stream'}
            </Button>
            <Button type="button" variant="outline" onClick={handleInterrupt}>
              Interrupt
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setTranscript([]);
              }}
            >
              Clear Transcript
            </Button>
          </div>
        </Card>
      </section>

      <Dialog
        open={Boolean(approvalRequest)}
        onOpenChange={(open) => {
          if (!open) {
            setApprovalRequest(null);
          }
        }}
        title="Tool Invocation Approval"
      >
        {approvalRequest ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <p>
              The agent requests permission to execute <strong>{approvalRequest.toolName ?? 'a tool'}</strong>.
            </p>
            <pre
              style={{
                background: '#0f172a',
                color: '#e2e8f0',
                padding: '0.75rem',
                borderRadius: '0.75rem',
                maxHeight: '240px',
                overflow: 'auto'
              }}
            >
              {JSON.stringify(approvalRequest.rawItem ?? {}, null, 2)}
            </pre>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <Button variant="outline" onClick={() => handleApproval(false)}>
                Deny
              </Button>
              <Button onClick={() => handleApproval(true)}>Approve</Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </main>
  );
}
