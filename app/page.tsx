'use client'

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { callAIAgent } from '@/lib/aiAgent'
import { uploadAndTrainDocument, getDocuments, deleteDocuments, crawlWebsite, validateFile, type RAGDocument } from '@/lib/ragKnowledgeBase'
import { FiSend, FiPhone, FiPhoneOff, FiMic, FiMicOff, FiClock, FiMessageSquare, FiSearch, FiChevronDown, FiChevronUp, FiUpload, FiTrash2, FiDatabase, FiX, FiGlobe, FiFile, FiPhoneCall, FiVolume2 } from 'react-icons/fi'

// ─── Constants ───────────────────────────────────────────────────────
const CHAT_AGENT_ID = '69a05eb828ff44f54371a2bc'
const VOICE_AGENT_ID = '69a05eb8b352750363507f91'
const RAG_ID = '69a05ea0f572c99c0ffb783e'

// ─── Types ───────────────────────────────────────────────────────────
interface ChatMessage {
  role: 'user' | 'agent'
  text: string
  timestamp: Date
  confidence?: string
  category?: string
  followUpNeeded?: boolean
}

interface VoiceTranscript {
  role: string
  text: string
  timestamp: Date
}

interface HistoryItem {
  id: string
  channel: 'chat' | 'voice'
  timestamp: Date
  preview: string
  duration?: number
  messages: { role: string; text: string; timestamp: Date }[]
}

// ─── Error Boundary ──────────────────────────────────────────────────
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button
              onClick={() => this.setState({ hasError: false, error: '' })}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm"
            >
              Try again
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// ─── Markdown renderer ──────────────────────────────────────────────
function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      part
    )
  )
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-1.5">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return (
            <h4 key={i} className="font-semibold text-sm mt-3 mb-1">
              {line.slice(4)}
            </h4>
          )
        if (line.startsWith('## '))
          return (
            <h3 key={i} className="font-semibold text-base mt-3 mb-1">
              {line.slice(3)}
            </h3>
          )
        if (line.startsWith('# '))
          return (
            <h2 key={i} className="font-bold text-lg mt-4 mb-2">
              {line.slice(2)}
            </h2>
          )
        if (line.startsWith('- ') || line.startsWith('* '))
          return (
            <li key={i} className="ml-4 list-disc text-sm">
              {formatInline(line.slice(2))}
            </li>
          )
        if (/^\d+\.\s/.test(line))
          return (
            <li key={i} className="ml-4 list-decimal text-sm">
              {formatInline(line.replace(/^\d+\.\s/, ''))}
            </li>
          )
        if (!line.trim()) return <div key={i} className="h-1" />
        return (
          <p key={i} className="text-sm leading-relaxed">
            {formatInline(line)}
          </p>
        )
      })}
    </div>
  )
}

// ─── Sample Data ─────────────────────────────────────────────────────
const SAMPLE_CHAT_MESSAGES: ChatMessage[] = [
  { role: 'user', text: 'What are your business hours?', timestamp: new Date(Date.now() - 300000) },
  {
    role: 'agent',
    text: 'Our business hours are **Monday through Friday, 9:00 AM to 6:00 PM EST**. We also offer limited support on Saturdays from 10:00 AM to 2:00 PM EST.\n\nFor urgent matters outside business hours, you can:\n- Leave a voicemail at our main line\n- Submit a ticket through our online portal\n- Use our self-service knowledge base',
    timestamp: new Date(Date.now() - 290000),
    confidence: 'high',
    category: 'General Inquiry',
    followUpNeeded: false,
  },
  { role: 'user', text: 'How do I return a product?', timestamp: new Date(Date.now() - 200000) },
  {
    role: 'agent',
    text: 'To return a product, please follow these steps:\n\n1. Log into your account and navigate to **Order History**\n2. Select the order containing the item you wish to return\n3. Click **Request Return** and choose your reason\n4. Print the prepaid shipping label\n5. Pack the item securely and drop it off at any authorized shipping location\n\nReturns must be initiated within **30 days** of delivery. Refunds are processed within 5-7 business days after we receive the item.',
    timestamp: new Date(Date.now() - 190000),
    confidence: 'high',
    category: 'Returns & Refunds',
    followUpNeeded: false,
  },
  { role: 'user', text: 'Can I get a discount on my next order?', timestamp: new Date(Date.now() - 100000) },
  {
    role: 'agent',
    text: 'I appreciate your interest! While I cannot directly apply discounts, here are some ways to save:\n\n- **Newsletter signup**: Get 10% off your first order\n- **Loyalty program**: Earn points on every purchase\n- **Seasonal sales**: Check our promotions page regularly\n\nWould you like me to help you sign up for our loyalty program?',
    timestamp: new Date(Date.now() - 95000),
    confidence: 'medium',
    category: 'Promotions',
    followUpNeeded: true,
  },
]

const SAMPLE_HISTORY: HistoryItem[] = [
  {
    id: 'sh1',
    channel: 'chat',
    timestamp: new Date(Date.now() - 3600000),
    preview: 'What are your business hours?',
    messages: [
      { role: 'user', text: 'What are your business hours?', timestamp: new Date(Date.now() - 3600000) },
      { role: 'agent', text: 'Our business hours are Monday through Friday, 9:00 AM to 6:00 PM EST.', timestamp: new Date(Date.now() - 3595000) },
    ],
  },
  {
    id: 'sh2',
    channel: 'voice',
    timestamp: new Date(Date.now() - 7200000),
    preview: 'Voice call about order status inquiry',
    duration: 185,
    messages: [
      { role: 'user', text: 'Hi, I want to check on my order status', timestamp: new Date(Date.now() - 7200000) },
      { role: 'agent', text: 'Of course! Could you provide me with your order number?', timestamp: new Date(Date.now() - 7190000) },
      { role: 'user', text: 'It is ORD-2024-5832', timestamp: new Date(Date.now() - 7180000) },
      { role: 'agent', text: 'Your order is currently in transit and expected to arrive by tomorrow.', timestamp: new Date(Date.now() - 7170000) },
    ],
  },
  {
    id: 'sh3',
    channel: 'chat',
    timestamp: new Date(Date.now() - 10800000),
    preview: 'How do I return a product?',
    messages: [
      { role: 'user', text: 'How do I return a product?', timestamp: new Date(Date.now() - 10800000) },
      { role: 'agent', text: 'To return a product, log into your account and navigate to Order History, then select Request Return.', timestamp: new Date(Date.now() - 10795000) },
    ],
  },
]

const QUICK_ACTIONS = [
  'What are your hours?',
  'Return policy',
  'Track my order',
  'Contact support',
]

// ─── Helpers ────────────────────────────────────────────────────────
function formatTime(date: Date | undefined | null): string {
  if (!date) return ''
  try {
    return new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

function formatDuration(seconds: number | undefined | null): string {
  if (!seconds || seconds <= 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 11)
}

// ─── Knowledge Base Modal ───────────────────────────────────────────
function KnowledgeBaseModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean
  onClose: () => void
}) {
  const [documents, setDocuments] = useState<RAGDocument[]>([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [crawlUrl, setCrawlUrl] = useState('')
  const [crawling, setCrawling] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadDocs = useCallback(async () => {
    setLoading(true)
    try {
      const result = await getDocuments(RAG_ID)
      if (result.success && Array.isArray(result.documents)) {
        setDocuments(result.documents)
      }
    } catch {
      // silent
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isOpen) {
      loadDocs()
    }
  }, [isOpen, loadDocs])

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const validation = validateFile(file)
    if (!validation.valid) {
      setStatusMsg(validation.error ?? 'Invalid file type')
      return
    }
    setUploading(true)
    setStatusMsg('')
    try {
      const result = await uploadAndTrainDocument(RAG_ID, file)
      if (result.success) {
        setStatusMsg('Document uploaded successfully')
        await loadDocs()
      } else {
        setStatusMsg(result.error ?? 'Upload failed')
      }
    } catch {
      setStatusMsg('Upload failed')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleDelete = async (fileName: string) => {
    setLoading(true)
    try {
      const result = await deleteDocuments(RAG_ID, [fileName])
      if (result.success) {
        setStatusMsg('Document deleted')
        await loadDocs()
      } else {
        setStatusMsg(result.error ?? 'Delete failed')
      }
    } catch {
      setStatusMsg('Delete failed')
    } finally {
      setLoading(false)
    }
  }

  const handleCrawl = async () => {
    if (!crawlUrl.trim()) return
    setCrawling(true)
    setStatusMsg('')
    try {
      const result = await crawlWebsite(RAG_ID, crawlUrl.trim())
      if (result.success) {
        setStatusMsg('Website crawled successfully')
        setCrawlUrl('')
        await loadDocs()
      } else {
        setStatusMsg(result.error ?? 'Crawl failed')
      }
    } catch {
      setStatusMsg('Crawl failed')
    } finally {
      setCrawling(false)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="bg-card border border-border rounded-2xl shadow-xl w-full max-w-lg mx-4 max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-border">
          <div className="flex items-center gap-2.5">
            <FiDatabase className="w-5 h-5 text-foreground" />
            <h2 className="text-lg font-semibold text-foreground">Knowledge Base</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-accent transition-colors">
            <FiX className="w-5 h-5 text-muted-foreground" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {statusMsg && (
            <div className="text-sm px-3 py-2 rounded-lg bg-accent text-accent-foreground">
              {statusMsg}
            </div>
          )}

          {/* Upload */}
          <div>
            <h3 className="text-sm font-medium text-foreground mb-2">Upload Document</h3>
            <p className="text-xs text-muted-foreground mb-3">Supports PDF, DOCX, and TXT files</p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt"
              onChange={handleUpload}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border bg-background hover:bg-accent text-foreground text-sm transition-all disabled:opacity-50"
            >
              {uploading ? (
                <span className="w-4 h-4 border-2 border-foreground/30 border-t-foreground rounded-full animate-spin" />
              ) : (
                <FiUpload className="w-4 h-4" />
              )}
              {uploading ? 'Uploading...' : 'Choose File'}
            </button>
          </div>

          {/* Crawl */}
          <div>
            <h3 className="text-sm font-medium text-foreground mb-2">Crawl Website</h3>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <FiGlobe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="url"
                  placeholder="https://example.com"
                  value={crawlUrl}
                  onChange={(e) => setCrawlUrl(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <button
                onClick={handleCrawl}
                disabled={crawling || !crawlUrl.trim()}
                className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-all disabled:opacity-50"
              >
                {crawling ? 'Crawling...' : 'Crawl'}
              </button>
            </div>
          </div>

          {/* Documents List */}
          <div>
            <h3 className="text-sm font-medium text-foreground mb-2">Documents</h3>
            {loading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-12 bg-muted rounded-xl animate-pulse" />
                ))}
              </div>
            ) : documents.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">No documents uploaded yet</p>
            ) : (
              <div className="space-y-2">
                {documents.map((doc, idx) => (
                  <div key={doc.id ?? idx} className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-background border border-border">
                    <div className="flex items-center gap-2 min-w-0">
                      <FiFile className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                      <span className="text-sm text-foreground truncate">{doc.fileName}</span>
                      {doc.status && (
                        <span className={`text-xs px-2 py-0.5 rounded-full flex-shrink-0 ${doc.status === 'active' ? 'bg-green-100 text-green-700' : doc.status === 'processing' ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'}`}>
                          {doc.status}
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => handleDelete(doc.fileName)}
                      className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors flex-shrink-0"
                    >
                      <FiTrash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Chat Tab ───────────────────────────────────────────────────────
function ChatTab({
  messages,
  setMessages,
  inputMessage,
  setInputMessage,
  isTyping,
  setIsTyping,
  addToHistory,
  setActiveAgentId,
  showSample,
}: {
  messages: ChatMessage[]
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>
  inputMessage: string
  setInputMessage: React.Dispatch<React.SetStateAction<string>>
  isTyping: boolean
  setIsTyping: React.Dispatch<React.SetStateAction<boolean>>
  addToHistory: (item: HistoryItem) => void
  setActiveAgentId: React.Dispatch<React.SetStateAction<string | null>>
  showSample: boolean
}) {
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const displayMessages = showSample && messages.length === 0 ? SAMPLE_CHAT_MESSAGES : messages

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [displayMessages, isTyping])

  const handleSend = async () => {
    if (!inputMessage.trim()) return
    const userMsg: ChatMessage = { role: 'user', text: inputMessage, timestamp: new Date() }
    setMessages((prev) => [...prev, userMsg])
    const sentText = inputMessage
    setInputMessage('')
    setIsTyping(true)
    setActiveAgentId(CHAT_AGENT_ID)

    try {
      const result = await callAIAgent(sentText, CHAT_AGENT_ID)

      let responseText = ''
      let confidence = ''
      let category = ''
      let followUpNeeded = false

      if (result?.response?.result) {
        const r = result.response.result
        responseText = r.response_text || r.text || ''
        confidence = r.confidence || ''
        category = r.category || ''
        followUpNeeded = r.follow_up_needed || false
      } else if (result?.response?.message) {
        responseText = result.response.message
      }

      if (!responseText && result?.raw_response) {
        try {
          const parsed = JSON.parse(result.raw_response)
          responseText = parsed.response_text || parsed.text || JSON.stringify(parsed)
        } catch {
          responseText = result.raw_response
        }
      }

      const agentMsg: ChatMessage = {
        role: 'agent',
        text: responseText || 'I apologize, I could not process your request.',
        timestamp: new Date(),
        confidence,
        category,
        followUpNeeded,
      }
      setMessages((prev) => [...prev, agentMsg])

      addToHistory({
        id: generateId(),
        channel: 'chat',
        messages: [userMsg, agentMsg],
        timestamp: new Date(),
        preview: sentText.substring(0, 100),
      })
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'agent' as const,
          text: 'Sorry, I encountered an error. Please try again.',
          timestamp: new Date(),
          confidence: '',
          category: '',
          followUpNeeded: false,
        },
      ])
    } finally {
      setIsTyping(false)
      setActiveAgentId(null)
    }
  }

  const handleQuickAction = (text: string) => {
    setInputMessage(text)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {displayMessages.length === 0 && !isTyping ? (
          <div className="flex flex-col items-center justify-center h-full text-center py-16">
            <div className="w-16 h-16 rounded-2xl bg-accent flex items-center justify-center mb-4">
              <FiMessageSquare className="w-7 h-7 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold text-foreground mb-2">Start a Conversation</h3>
            <p className="text-sm text-muted-foreground max-w-sm mb-6">Ask any customer service question. Our AI agent is trained on your knowledge base to provide accurate, helpful responses.</p>
            <div className="flex flex-wrap gap-2 justify-center max-w-md">
              {QUICK_ACTIONS.map((qa) => (
                <button
                  key={qa}
                  onClick={() => handleQuickAction(qa)}
                  className="px-3.5 py-2 rounded-xl bg-card border border-border text-sm text-foreground hover:bg-accent transition-all hover:shadow-md"
                >
                  {qa}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {displayMessages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className="max-w-[80%] md:max-w-[70%]">
                  <div className={`px-4 py-3 rounded-2xl ${msg.role === 'user' ? 'bg-primary text-primary-foreground rounded-br-md' : 'bg-white/75 backdrop-blur-[16px] border border-white/[0.18] text-foreground shadow-md rounded-bl-md'}`}>
                    {msg.role === 'agent' ? renderMarkdown(msg.text) : <p className="text-sm leading-relaxed">{msg.text}</p>}
                  </div>
                  <div className={`flex items-center gap-2 mt-1.5 px-1 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <span className="text-[11px] text-muted-foreground">{formatTime(msg.timestamp)}</span>
                    {msg.role === 'agent' && msg.confidence && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${msg.confidence === 'high' ? 'bg-green-100 text-green-700' : msg.confidence === 'medium' ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'}`}>
                        {msg.confidence}
                      </span>
                    )}
                    {msg.role === 'agent' && msg.category && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-accent text-accent-foreground font-medium">
                        {msg.category}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {isTyping && (
              <div className="flex justify-start">
                <div className="bg-white/75 backdrop-blur-[16px] border border-white/[0.18] shadow-md rounded-2xl rounded-bl-md px-5 py-3.5">
                  <div className="flex gap-1.5 items-center">
                    <span className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Quick chips when messages exist */}
      {displayMessages.length > 0 && (
        <div className="px-4 pb-2">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {QUICK_ACTIONS.map((qa) => (
              <button
                key={qa}
                onClick={() => handleQuickAction(qa)}
                className="px-3 py-1.5 rounded-full bg-accent text-accent-foreground text-xs whitespace-nowrap hover:bg-accent/80 transition-colors border border-border/50"
              >
                {qa}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input bar */}
      <div className="p-4 border-t border-border bg-card/50 backdrop-blur-sm">
        <div className="flex items-end gap-2 max-w-3xl mx-auto">
          <div className="flex-1">
            <textarea
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type your message..."
              rows={1}
              className="w-full resize-none px-4 py-3 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring placeholder:text-muted-foreground"
              style={{ letterSpacing: '-0.01em', lineHeight: '1.55' }}
            />
          </div>
          <button
            onClick={handleSend}
            disabled={!inputMessage.trim() || isTyping}
            className="p-3 rounded-xl bg-primary text-primary-foreground hover:opacity-90 transition-all disabled:opacity-40 flex-shrink-0 shadow-md"
          >
            {isTyping ? (
              <span className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin block" />
            ) : (
              <FiSend className="w-5 h-5" />
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Voice Tab ──────────────────────────────────────────────────────
function VoiceTab({
  addToHistory,
  setActiveAgentId,
  showSample,
}: {
  addToHistory: (item: HistoryItem) => void
  setActiveAgentId: React.Dispatch<React.SetStateAction<string | null>>
  showSample: boolean
}) {
  const [callActive, setCallActive] = useState(false)
  const [callConnecting, setCallConnecting] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const isMutedRef = useRef(false)
  const [transcripts, setTranscripts] = useState<VoiceTranscript[]>([])
  const [callDuration, setCallDuration] = useState(0)
  const [callEnded, setCallEnded] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const nextPlayTimeRef = useRef<number>(0)
  const sampleRateRef = useRef<number>(24000)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const callStartRef = useRef<number>(0)
  const transcriptsEndRef = useRef<HTMLDivElement>(null)

  const sampleTranscripts: VoiceTranscript[] = useMemo(
    () => [
      { role: 'agent', text: 'Hello! Thank you for calling our support line. How can I help you today?', timestamp: new Date(Date.now() - 60000) },
      { role: 'user', text: 'Hi, I need help with my recent order.', timestamp: new Date(Date.now() - 50000) },
      { role: 'agent', text: 'Of course! I would be happy to help. Could you please provide your order number?', timestamp: new Date(Date.now() - 40000) },
      { role: 'user', text: 'Sure, it is ORD-2024-7821.', timestamp: new Date(Date.now() - 30000) },
      { role: 'agent', text: 'I found your order. It was shipped yesterday and is expected to arrive within 2-3 business days. Would you like me to send you a tracking link?', timestamp: new Date(Date.now() - 20000) },
    ],
    []
  )

  const displayTranscripts = showSample && transcripts.length === 0 && !callActive ? sampleTranscripts : transcripts

  useEffect(() => {
    transcriptsEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [displayTranscripts])

  useEffect(() => {
    isMutedRef.current = isMuted
  }, [isMuted])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
      cleanupVoice()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cleanupVoice = () => {
    processorRef.current?.disconnect()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    if (audioContextRef.current?.state !== 'closed') {
      try {
        audioContextRef.current?.close()
      } catch {
        // ok
      }
    }
    processorRef.current = null
    streamRef.current = null
    audioContextRef.current = null
    nextPlayTimeRef.current = 0
  }

  const playAudioChunk = (base64Audio: string) => {
    if (!audioContextRef.current) return
    const audioCtx = audioContextRef.current
    try {
      const binaryStr = atob(base64Audio)
      const bytes = new Uint8Array(binaryStr.length)
      for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i)

      const pcm16 = new Int16Array(bytes.buffer)
      const float32 = new Float32Array(pcm16.length)
      for (let i = 0; i < pcm16.length; i++) float32[i] = pcm16[i] / 32768

      const buffer = audioCtx.createBuffer(1, float32.length, sampleRateRef.current)
      buffer.getChannelData(0).set(float32)

      const sourceNode = audioCtx.createBufferSource()
      sourceNode.buffer = buffer
      sourceNode.connect(audioCtx.destination)

      const now = audioCtx.currentTime
      const startTime = Math.max(now, nextPlayTimeRef.current)
      sourceNode.start(startTime)
      nextPlayTimeRef.current = startTime + buffer.duration
    } catch {
      // audio decode error
    }
  }

  const startCall = async () => {
    setCallConnecting(true)
    setCallEnded(false)
    setTranscripts([])
    setCallDuration(0)
    setActiveAgentId(VOICE_AGENT_ID)

    try {
      const res = await fetch('https://voice-sip.studio.lyzr.ai/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: VOICE_AGENT_ID }),
      })
      const data = await res.json()
      sampleRateRef.current = data.audioConfig?.sampleRate || 24000

      const ws = new WebSocket(data.wsUrl)
      wsRef.current = ws

      ws.onopen = async () => {
        setCallActive(true)
        setCallConnecting(false)
        callStartRef.current = Date.now()

        timerRef.current = setInterval(() => {
          setCallDuration(Math.floor((Date.now() - callStartRef.current) / 1000))
        }, 1000)

        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
          streamRef.current = stream

          const audioCtx = new AudioContext({ sampleRate: sampleRateRef.current })
          audioContextRef.current = audioCtx

          const source = audioCtx.createMediaStreamSource(stream)
          const processor = audioCtx.createScriptProcessor(4096, 1, 1)
          processorRef.current = processor

          processor.onaudioprocess = (e) => {
            if (isMutedRef.current) return
            const inputData = e.inputBuffer.getChannelData(0)
            const pcm16 = new Int16Array(inputData.length)
            for (let i = 0; i < inputData.length; i++) {
              const s = Math.max(-1, Math.min(1, inputData[i]))
              pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
            }
            const base64 = btoa(String.fromCharCode(...new Uint8Array(pcm16.buffer)))
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'audio', audio: base64, sampleRate: sampleRateRef.current }))
            }
          }

          // Connect through silent gain to prevent echo
          const silentGain = audioCtx.createGain()
          silentGain.gain.value = 0
          silentGain.connect(audioCtx.destination)
          source.connect(processor)
          processor.connect(silentGain)
        } catch {
          // mic access denied
        }
      }

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)
          if (msg.type === 'audio' && msg.audio) {
            playAudioChunk(msg.audio)
          } else if (msg.type === 'transcript') {
            setTranscripts((prev) => [
              ...prev,
              { role: msg.role || 'agent', text: msg.text, timestamp: new Date() },
            ])
          } else if (msg.type === 'clear') {
            nextPlayTimeRef.current = 0
          }
        } catch {
          // parse error
        }
      }

      ws.onerror = () => {
        setCallActive(false)
        setCallConnecting(false)
        setActiveAgentId(null)
      }

      ws.onclose = () => {
        setCallActive(false)
        setCallConnecting(false)
        setCallEnded(true)
        setActiveAgentId(null)
        if (timerRef.current) clearInterval(timerRef.current)
        cleanupVoice()
      }
    } catch {
      setCallConnecting(false)
      setActiveAgentId(null)
    }
  }

  const endCall = () => {
    if (timerRef.current) clearInterval(timerRef.current)
    wsRef.current?.close()
    cleanupVoice()
    setCallActive(false)
    setCallEnded(true)
    setActiveAgentId(null)

    if (transcripts.length > 0) {
      addToHistory({
        id: generateId(),
        channel: 'voice',
        timestamp: new Date(),
        preview: transcripts[0]?.text?.substring(0, 100) ?? 'Voice call',
        duration: callDuration,
        messages: transcripts.map((t) => ({ role: t.role, text: t.text, timestamp: t.timestamp })),
      })
    }
  }

  const toggleMute = () => {
    setIsMuted((prev) => !prev)
  }

  const callStatusText = callConnecting
    ? 'Connecting...'
    : callActive
    ? 'In Call'
    : callEnded
    ? 'Call Ended'
    : 'Ready to Call'

  return (
    <div className="flex flex-col h-full items-center px-4 py-6 overflow-y-auto">
      {/* Call Card */}
      <div className="w-full max-w-md bg-white/75 backdrop-blur-[16px] border border-white/[0.18] rounded-2xl shadow-lg p-8 text-center mb-6">
        {/* Animated ring */}
        <div className="relative w-28 h-28 mx-auto mb-6">
          <div className={`absolute inset-0 rounded-full transition-colors ${callActive ? 'bg-green-500/10' : callConnecting ? 'bg-yellow-500/10' : 'bg-accent'}`} />
          {callActive && (
            <>
              <div className="absolute inset-0 rounded-full bg-green-500/10 animate-ping" style={{ animationDuration: '2s' }} />
              <div className="absolute inset-2 rounded-full bg-green-500/5 animate-ping" style={{ animationDuration: '2.5s', animationDelay: '0.5s' }} />
            </>
          )}
          {callConnecting && (
            <div className="absolute inset-0 rounded-full bg-yellow-500/10 animate-pulse" />
          )}
          <div className={`absolute inset-4 rounded-full flex items-center justify-center transition-colors ${callActive ? 'bg-green-500/20' : callConnecting ? 'bg-yellow-500/20' : 'bg-accent'}`}>
            {callActive ? (
              <FiPhoneCall className="w-10 h-10 text-green-600" />
            ) : callConnecting ? (
              <span className="w-10 h-10 border-4 border-yellow-500/30 border-t-yellow-500 rounded-full animate-spin block" />
            ) : (
              <FiPhone className="w-10 h-10 text-muted-foreground" />
            )}
          </div>
        </div>

        <h3 className="text-lg font-semibold text-foreground mb-1">{callStatusText}</h3>
        {callActive && (
          <p className="text-sm text-muted-foreground mb-4 tabular-nums font-mono">{formatDuration(callDuration)}</p>
        )}
        {!callActive && !callConnecting && !callEnded && (
          <p className="text-sm text-muted-foreground mb-4">Tap the button below to connect with our AI voice assistant</p>
        )}
        {callEnded && (
          <p className="text-sm text-muted-foreground mb-4">Call lasted {formatDuration(callDuration)}</p>
        )}

        <div className="flex items-center justify-center gap-3">
          {callActive && (
            <button
              onClick={toggleMute}
              className={`p-3.5 rounded-xl border transition-all ${isMuted ? 'bg-destructive/10 border-destructive/30 text-destructive' : 'bg-accent border-border text-foreground hover:bg-accent/80'}`}
            >
              {isMuted ? <FiMicOff className="w-5 h-5" /> : <FiMic className="w-5 h-5" />}
            </button>
          )}
          <button
            onClick={callActive ? endCall : startCall}
            disabled={callConnecting}
            className={`px-8 py-3.5 rounded-xl font-medium text-sm transition-all shadow-md disabled:opacity-50 ${callActive ? 'bg-destructive text-destructive-foreground hover:opacity-90' : 'bg-primary text-primary-foreground hover:opacity-90'}`}
          >
            {callConnecting ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin block" />
                Connecting
              </span>
            ) : callActive ? (
              <span className="flex items-center gap-2">
                <FiPhoneOff className="w-4 h-4" />
                End Call
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <FiPhone className="w-4 h-4" />
                Start Call
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Live Transcript */}
      <div className="w-full max-w-md flex-1 min-h-0">
        <div className="flex items-center gap-2 mb-3">
          <FiVolume2 className="w-4 h-4 text-muted-foreground" />
          <h3 className="text-sm font-medium text-foreground">Live Transcript</h3>
          {callActive && <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />}
        </div>
        <div className="bg-white/75 backdrop-blur-[16px] border border-white/[0.18] rounded-2xl shadow-md overflow-hidden">
          <div className="max-h-[300px] overflow-y-auto p-4 space-y-3">
            {displayTranscripts.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                {callActive ? 'Listening for conversation...' : 'Transcripts will appear here during a call'}
              </p>
            ) : (
              <>
                {displayTranscripts.map((t, i) => (
                  <div key={i} className={`flex ${t.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] px-3 py-2 rounded-xl text-sm ${t.role === 'user' ? 'bg-primary/10 text-foreground' : 'bg-accent text-accent-foreground'}`}>
                      <p className="leading-relaxed">{t.text}</p>
                      <span className="text-[10px] text-muted-foreground mt-1 block">{formatTime(t.timestamp)}</span>
                    </div>
                  </div>
                ))}
                <div ref={transcriptsEndRef} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── History Tab ────────────────────────────────────────────────────
function HistoryTab({
  history,
  showSample,
}: {
  history: HistoryItem[]
  showSample: boolean
}) {
  const [filter, setFilter] = useState<'all' | 'chat' | 'voice'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const displayHistory = showSample && history.length === 0 ? SAMPLE_HISTORY : history

  const filteredHistory = useMemo(() => {
    let items = displayHistory
    if (filter !== 'all') {
      items = items.filter((h) => h.channel === filter)
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      items = items.filter(
        (h) =>
          (h.preview?.toLowerCase() ?? '').includes(q) ||
          (Array.isArray(h.messages) &&
            h.messages.some((m) => (m.text?.toLowerCase() ?? '').includes(q)))
      )
    }
    return items
  }, [displayHistory, filter, searchQuery])

  return (
    <div className="flex flex-col h-full px-4 py-4 overflow-hidden">
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="flex-1 relative">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search transcripts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring placeholder:text-muted-foreground"
          />
        </div>
        <div className="flex gap-1.5 bg-accent rounded-xl p-1">
          {(['all', 'chat', 'voice'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all ${filter === f ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {f === 'all' ? 'All' : f === 'chat' ? 'Chat' : 'Voice'}
            </button>
          ))}
        </div>
      </div>

      {/* History list */}
      <div className="flex-1 overflow-y-auto space-y-3">
        {filteredHistory.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-14 h-14 rounded-2xl bg-accent flex items-center justify-center mb-4">
              <FiClock className="w-6 h-6 text-muted-foreground" />
            </div>
            <h3 className="text-base font-semibold text-foreground mb-1">No Interactions Yet</h3>
            <p className="text-sm text-muted-foreground max-w-xs">
              {searchQuery
                ? 'No results match your search. Try different keywords.'
                : 'Start a chat or voice call to see your interaction history here.'}
            </p>
          </div>
        ) : (
          filteredHistory.map((item) => (
            <div
              key={item.id}
              className="bg-white/75 backdrop-blur-[16px] border border-white/[0.18] rounded-2xl shadow-sm hover:shadow-md transition-shadow"
            >
              <button
                onClick={() => setExpandedId(expandedId === item.id ? null : item.id)}
                className="w-full text-left px-4 py-3.5 flex items-center gap-3"
              >
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${item.channel === 'chat' ? 'bg-blue-100 text-blue-600' : 'bg-green-100 text-green-600'}`}>
                  {item.channel === 'chat' ? (
                    <FiMessageSquare className="w-4 h-4" />
                  ) : (
                    <FiPhone className="w-4 h-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium uppercase tracking-wider ${item.channel === 'chat' ? 'bg-blue-100 text-blue-700' : 'bg-green-100 text-green-700'}`}>
                      {item.channel}
                    </span>
                    <span className="text-[11px] text-muted-foreground">{formatTime(item.timestamp)}</span>
                    {item.channel === 'voice' && item.duration != null && (
                      <span className="text-[11px] text-muted-foreground">{formatDuration(item.duration)}</span>
                    )}
                  </div>
                  <p className="text-sm text-foreground truncate">{item.preview}</p>
                </div>
                <div className="flex-shrink-0 text-muted-foreground">
                  {expandedId === item.id ? (
                    <FiChevronUp className="w-4 h-4" />
                  ) : (
                    <FiChevronDown className="w-4 h-4" />
                  )}
                </div>
              </button>

              {expandedId === item.id && (
                <div className="px-4 pb-4 border-t border-border/50">
                  <div className="pt-3 space-y-2.5 max-h-[300px] overflow-y-auto">
                    {Array.isArray(item.messages) &&
                      item.messages.map((msg, mi) => (
                        <div key={mi} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[85%] px-3 py-2 rounded-xl text-sm ${msg.role === 'user' ? 'bg-primary/10 text-foreground' : 'bg-accent text-accent-foreground'}`}>
                            <p className="leading-relaxed">{msg.text}</p>
                            <span className="text-[10px] text-muted-foreground mt-1 block">{formatTime(msg.timestamp)}</span>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

// ─── Agent Status Panel ─────────────────────────────────────────────
function AgentStatusPanel({ activeAgentId }: { activeAgentId: string | null }) {
  const agents = [
    { id: CHAT_AGENT_ID, name: 'Chat Support Agent', purpose: 'Text-based customer service via knowledge base' },
    { id: VOICE_AGENT_ID, name: 'Voice Support Agent', purpose: 'Voice-based customer service via knowledge base' },
  ]

  return (
    <div className="bg-white/75 backdrop-blur-[16px] border border-white/[0.18] rounded-2xl shadow-sm p-4">
      <div className="flex items-center gap-2 mb-3">
        <FiDatabase className="w-4 h-4 text-muted-foreground" />
        <h3 className="text-sm font-medium text-foreground">Agent Status</h3>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {agents.map((agent) => (
          <div key={agent.id} className="flex items-center gap-2.5">
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${activeAgentId === agent.id ? 'bg-green-500 animate-pulse' : 'bg-muted-foreground/30'}`} />
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground truncate">{agent.name}</p>
              <p className="text-[10px] text-muted-foreground truncate">{agent.purpose}</p>
            </div>
            {activeAgentId === agent.id && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-green-100 text-green-700 font-medium ml-auto flex-shrink-0">Active</span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Main Page ──────────────────────────────────────────────────────
export default function Page() {
  const [activeTab, setActiveTab] = useState<'chat' | 'voice' | 'history'>('chat')
  const [showSample, setShowSample] = useState(false)
  const [showKB, setShowKB] = useState(false)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputMessage, setInputMessage] = useState('')
  const [isTyping, setIsTyping] = useState(false)

  // History state
  const [history, setHistory] = useState<HistoryItem[]>([])

  const addToHistory = useCallback((item: HistoryItem) => {
    setHistory((prev) => [item, ...prev])
  }, [])

  const tabs = [
    { key: 'chat' as const, label: 'Chat', icon: FiMessageSquare },
    { key: 'voice' as const, label: 'Voice', icon: FiPhone },
    { key: 'history' as const, label: 'History', icon: FiClock },
  ]

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col" style={{ background: 'linear-gradient(135deg, hsl(210 20% 97%) 0%, hsl(220 25% 95%) 35%, hsl(200 20% 96%) 70%, hsl(230 15% 97%) 100%)' }}>
        {/* Top Nav */}
        <header className="sticky top-0 z-40 bg-white/80 backdrop-blur-[16px] border-b border-border/50">
          <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-primary flex items-center justify-center shadow-sm">
                <FiMessageSquare className="w-4 h-4 text-primary-foreground" />
              </div>
              <div>
                <h1 className="text-sm font-semibold text-foreground leading-tight" style={{ letterSpacing: '-0.01em' }}>OmniChannel</h1>
                <p className="text-[10px] text-muted-foreground leading-tight">Customer Service Hub</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {/* Sample data toggle */}
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <span className="text-xs text-muted-foreground hidden sm:inline">Sample Data</span>
                <div className="relative" role="switch" aria-checked={showSample}>
                  <input
                    type="checkbox"
                    checked={showSample}
                    onChange={(e) => setShowSample(e.target.checked)}
                    className="sr-only"
                  />
                  <div className={`w-9 h-5 rounded-full transition-colors ${showSample ? 'bg-primary' : 'bg-muted'}`} />
                  <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${showSample ? 'translate-x-4' : 'translate-x-0'}`} />
                </div>
              </label>
              {/* KB button */}
              <button
                onClick={() => setShowKB(true)}
                className="p-2 rounded-xl hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
                title="Knowledge Base"
              >
                <FiDatabase className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </header>

        {/* Tab Bar */}
        <div className="bg-white/60 backdrop-blur-sm border-b border-border/30">
          <div className="max-w-4xl mx-auto px-4">
            <div className="flex gap-0">
              {tabs.map((tab) => {
                const Icon = tab.icon
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition-all ${activeTab === tab.key ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'}`}
                  >
                    <Icon className="w-4 h-4" />
                    {tab.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Main Content */}
        <main className="flex-1 max-w-4xl mx-auto w-full flex flex-col min-h-0" style={{ height: 'calc(100vh - 112px)' }}>
          {activeTab === 'chat' && (
            <ChatTab
              messages={messages}
              setMessages={setMessages}
              inputMessage={inputMessage}
              setInputMessage={setInputMessage}
              isTyping={isTyping}
              setIsTyping={setIsTyping}
              addToHistory={addToHistory}
              setActiveAgentId={setActiveAgentId}
              showSample={showSample}
            />
          )}
          {activeTab === 'voice' && (
            <VoiceTab
              addToHistory={addToHistory}
              setActiveAgentId={setActiveAgentId}
              showSample={showSample}
            />
          )}
          {activeTab === 'history' && (
            <HistoryTab history={history} showSample={showSample} />
          )}
        </main>

        {/* Agent Status */}
        <div className="max-w-4xl mx-auto w-full px-4 pb-4">
          <AgentStatusPanel activeAgentId={activeAgentId} />
        </div>

        {/* Knowledge Base Modal */}
        <KnowledgeBaseModal isOpen={showKB} onClose={() => setShowKB(false)} />
      </div>
    </ErrorBoundary>
  )
}
