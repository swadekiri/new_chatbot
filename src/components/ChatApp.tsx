'use client';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, convertFileListToFileUIParts, FileUIPart } from 'ai';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MessageSquare, Plus, Trash2, Menu, X, Send, Paperclip, LogOut } from 'lucide-react';
import { signOut } from 'next-auth/react';
import { MAX_ATTACHMENTS, scanBrowserFile } from '@/lib/attachment-security';

interface Conversation {
  id: string;
  title: string;
  leadContact?: string | null;
  targetLanguage?: string | null;
  consentAcceptedAt?: string | null;
  endedAt?: string | null;
  createdAt: string;
}

const SUGGESTIONS = [
  'What are your operating hours?',
  'How do I request surplus property?',
  'How do I send a package?',
  'What office supplies are available?',
];
const LANGUAGE_OPTIONS = [
  { label: 'English only', value: 'English' },
  { label: 'Tagalog', value: 'Tagalog' },
  { label: 'Spanish', value: 'Spanish' },
  { label: 'Japanese', value: 'Japanese' },
  { label: 'Korean', value: 'Korean' },
];
const UI_COPY = {
  English: {
    beforeStart: 'Before You Start',
    intro: 'BYU-Hawaii Facilities, Receiving, and Distribution provides this chatbot for campus support and appropriate use of university IT resources.',
    languageLabel: 'Response language',
    languagePlaceholder: 'Select a language',
    languageHelp: 'Choose your language first. The terms, common questions, and assistant responses will use this setting.',
    terms1: 'By continuing, you agree to use this service respectfully and in alignment with BYU-Hawaii standards, the CES Honor Code, dress and grooming standards, institutional values, and applicable school policies.',
    terms2: 'The Office of Honor mission states: "The mission of the Office of Honor is to help students become covenant-keeping disciples of Jesus Christ by supporting them in understanding and honoring their commitment to live the CES Honor Code and dress and grooming standards."',
    terms3: 'This chat may be recorded, reviewed, and stored for AI database learning, service improvement, school policy compliance, security, and appropriate-use monitoring of IT resources.',
    honorCode: 'Review the CES Honor Code',
    contactLabel: 'Student ID or BYUH email',
    contactPlaceholder: 'student ID or name@go.byuh.edu',
    contactError: 'Enter your BYUH email address or student ID to start.',
    startButton: 'Accept and Start Chat',
    startingButton: 'Starting Chat...',
    commonQuestionsTitle: 'Common questions',
    commonQuestionsHelp: 'Pick one to start the conversation.',
    welcomeTitle: 'How can I help you today?',
    welcomeBody: "I'm your Campus Receiving & Distribution assistant. Ask me about packages, mail, deliveries, office supplies, and more.",
    inactivePrompt: 'Complete the required BYU-Hawaii chat terms and contact form before sending a message.',
    inputPlaceholder: 'Ask about packages, mail, deliveries... or attach an image',
    leadPlaceholder: 'Complete lead capture to start',
    endedPlaceholder: 'This chat has ended',
    attachmentTitle: 'Attach an image',
    basedOn: 'Answers are based on official BYUH Facilities Management content.',
    suggestions: SUGGESTIONS,
  },
  Tagalog: {
    beforeStart: 'Bago Ka Magsimula',
    intro: 'Ibinibigay ng BYU-Hawaii Facilities, Receiving, and Distribution ang chatbot na ito para sa suporta sa campus at wastong paggamit ng university IT resources.',
    languageLabel: 'Wika ng sagot',
    languagePlaceholder: 'Pumili ng wika',
    languageHelp: 'Piliin muna ang iyong wika. Gagamitin ito sa mga tuntunin, karaniwang tanong, at mga sagot ng assistant.',
    terms1: 'Sa pagpapatuloy, sumasang-ayon kang gamitin ang serbisyong ito nang may paggalang at ayon sa mga pamantayan ng BYU-Hawaii, CES Honor Code, dress and grooming standards, institutional values, at mga naaangkop na patakaran ng paaralan.',
    terms2: 'Ang misyon ng Office of Honor ay: "Tulungan ang mga estudyante na maging mga disipulong tumutupad sa tipan ni Jesucristo sa pamamagitan ng pagsuporta sa kanila sa pag-unawa at paggalang sa kanilang pangakong ipamuhay ang CES Honor Code at dress and grooming standards."',
    terms3: 'Maaaring i-record, repasuhin, at itago ang chat na ito para sa AI database learning, pagpapahusay ng serbisyo, pagsunod sa patakaran ng paaralan, seguridad, at pagsubaybay sa wastong paggamit ng IT resources.',
    honorCode: 'Tingnan ang CES Honor Code',
    contactLabel: 'Student ID o BYUH email',
    contactPlaceholder: 'student ID o name@go.byuh.edu',
    contactError: 'Ilagay ang iyong BYUH email address o student ID upang magsimula.',
    startButton: 'Tanggapin at Simulan ang Chat',
    startingButton: 'Sinisimulan ang Chat...',
    commonQuestionsTitle: 'Karaniwang tanong',
    commonQuestionsHelp: 'Pumili ng isa upang simulan ang usapan.',
    welcomeTitle: 'Paano kita matutulungan ngayon?',
    welcomeBody: 'Ako ang iyong Campus Receiving & Distribution assistant. Magtanong tungkol sa packages, mail, deliveries, office supplies, at iba pa.',
    inactivePrompt: 'Kumpletuhin ang kinakailangang BYU-Hawaii chat terms at contact form bago magpadala ng mensahe.',
    inputPlaceholder: 'Magtanong tungkol sa packages, mail, deliveries... o mag-attach ng larawan',
    leadPlaceholder: 'Kumpletuhin ang lead capture upang magsimula',
    endedPlaceholder: 'Tapos na ang chat na ito',
    attachmentTitle: 'Mag-attach ng larawan',
    basedOn: 'Ang mga sagot ay batay sa opisyal na BYUH Facilities Management content.',
    suggestions: [
      'Ano ang inyong operating hours?',
      'Paano ako hihiling ng surplus property?',
      'Paano ako magpapadala ng package?',
      'Anong office supplies ang available?',
    ],
  },
  Spanish: {
    beforeStart: 'Antes de Empezar',
    intro: 'BYU-Hawaii Facilities, Receiving, and Distribution ofrece este chatbot para apoyo en el campus y uso apropiado de los recursos de TI de la universidad.',
    languageLabel: 'Idioma de respuesta',
    languagePlaceholder: 'Seleccione un idioma',
    languageHelp: 'Elija su idioma primero. Los terminos, preguntas comunes y respuestas del asistente usaran esta seleccion.',
    terms1: 'Al continuar, usted acepta usar este servicio con respeto y de acuerdo con los estandares de BYU-Hawaii, el Codigo de Honor CES, las normas de vestimenta y arreglo personal, los valores institucionales y las politicas escolares aplicables.',
    terms2: 'La mision de la Office of Honor dice: "Ayudar a los estudiantes a llegar a ser discipulos de Jesucristo que guardan convenios, apoyandolos para que comprendan y honren su compromiso de vivir el Codigo de Honor CES y las normas de vestimenta y arreglo personal."',
    terms3: 'Este chat puede ser grabado, revisado y almacenado para aprendizaje de base de datos de IA, mejora del servicio, cumplimiento de politicas escolares, seguridad y monitoreo del uso apropiado de recursos de TI.',
    honorCode: 'Revisar el Codigo de Honor CES',
    contactLabel: 'ID de estudiante o correo BYUH',
    contactPlaceholder: 'ID de estudiante o name@go.byuh.edu',
    contactError: 'Ingrese su correo BYUH o ID de estudiante para empezar.',
    startButton: 'Aceptar y Empezar Chat',
    startingButton: 'Iniciando Chat...',
    commonQuestionsTitle: 'Preguntas comunes',
    commonQuestionsHelp: 'Elija una para iniciar la conversacion.',
    welcomeTitle: 'Como puedo ayudarle hoy?',
    welcomeBody: 'Soy su asistente de Campus Receiving & Distribution. Pregunte sobre paquetes, correo, entregas, suministros de oficina y mas.',
    inactivePrompt: 'Complete los terminos requeridos del chat de BYU-Hawaii y el formulario de contacto antes de enviar un mensaje.',
    inputPlaceholder: 'Pregunte sobre paquetes, correo, entregas... o adjunte una imagen',
    leadPlaceholder: 'Complete el registro inicial para empezar',
    endedPlaceholder: 'Este chat ha terminado',
    attachmentTitle: 'Adjuntar una imagen',
    basedOn: 'Las respuestas se basan en contenido oficial de BYUH Facilities Management.',
    suggestions: [
      'Cuales son sus horarios de atencion?',
      'Como solicito propiedad excedente?',
      'Como envio un paquete?',
      'Que suministros de oficina estan disponibles?',
    ],
  },
  Japanese: {
    beforeStart: '始める前に',
    intro: 'BYU-Hawaii Facilities, Receiving, and Distribution は、キャンパスサポートと大学ITリソースの適切な利用のためにこのチャットボットを提供しています。',
    languageLabel: '回答言語',
    languagePlaceholder: '言語を選択',
    languageHelp: '最初に言語を選んでください。利用条件、よくある質問、アシスタントの回答にこの設定が使われます。',
    terms1: '続行することで、このサービスを敬意をもって利用し、BYU-Hawaii の基準、CES Honor Code、服装と身だしなみの基準、大学の価値観、および適用される学校方針に従うことに同意します。',
    terms2: 'Office of Honor の使命は、「学生がCES Honor Codeと服装・身だしなみの基準を理解し守ることを支援し、イエス・キリストの聖約を守る弟子となるよう助けること」です。',
    terms3: 'このチャットは、AIデータベース学習、サービス改善、学校方針の遵守、セキュリティ、ITリソースの適切な利用監視のために記録、確認、保存される場合があります。',
    honorCode: 'CES Honor Codeを確認',
    contactLabel: 'Student ID または BYUHメール',
    contactPlaceholder: 'student ID または name@go.byuh.edu',
    contactError: '開始するにはBYUHメールアドレスまたはStudent IDを入力してください。',
    startButton: '同意してチャットを開始',
    startingButton: 'チャットを開始しています...',
    commonQuestionsTitle: 'よくある質問',
    commonQuestionsHelp: '会話を始める質問を選んでください。',
    welcomeTitle: '今日はどのようにお手伝いできますか?',
    welcomeBody: 'Campus Receiving & Distribution assistantです。荷物、郵便、配達、事務用品などについて質問できます。',
    inactivePrompt: 'メッセージを送信する前に、BYU-Hawaiiのチャット利用条件と連絡先フォームを完了してください。',
    inputPlaceholder: '荷物、郵便、配達について質問... または画像を添付',
    leadPlaceholder: '開始するにはリード情報を入力してください',
    endedPlaceholder: 'このチャットは終了しました',
    attachmentTitle: '画像を添付',
    basedOn: '回答はBYUH Facilities Managementの公式コンテンツに基づいています。',
    suggestions: [
      '営業時間は何時ですか?',
      '余剰品はどのように申請しますか?',
      '荷物はどのように送りますか?',
      '利用できる事務用品は何ですか?',
    ],
  },
  Korean: {
    beforeStart: '시작하기 전에',
    intro: 'BYU-Hawaii Facilities, Receiving, and Distribution은 캠퍼스 지원과 대학 IT 자원의 적절한 사용을 위해 이 챗봇을 제공합니다.',
    languageLabel: '응답 언어',
    languagePlaceholder: '언어 선택',
    languageHelp: '먼저 언어를 선택하세요. 이용 약관, 자주 묻는 질문, assistant 응답에 이 설정이 사용됩니다.',
    terms1: '계속 진행하면 이 서비스를 존중하는 태도로 사용하고 BYU-Hawaii 기준, CES Honor Code, 복장 및 용모 기준, 기관 가치, 적용되는 학교 정책을 따르는 데 동의합니다.',
    terms2: 'Office of Honor의 사명은 "학생들이 CES Honor Code와 복장 및 용모 기준을 이해하고 지키겠다는 약속을 존중하도록 지원하여 예수 그리스도의 성약을 지키는 제자가 되도록 돕는 것"입니다.',
    terms3: '이 채팅은 AI 데이터베이스 학습, 서비스 개선, 학교 정책 준수, 보안, IT 자원의 적절한 사용 모니터링을 위해 기록, 검토, 저장될 수 있습니다.',
    honorCode: 'CES Honor Code 보기',
    contactLabel: 'Student ID 또는 BYUH 이메일',
    contactPlaceholder: 'student ID 또는 name@go.byuh.edu',
    contactError: '시작하려면 BYUH 이메일 주소 또는 Student ID를 입력하세요.',
    startButton: '동의하고 채팅 시작',
    startingButton: '채팅 시작 중...',
    commonQuestionsTitle: '자주 묻는 질문',
    commonQuestionsHelp: '대화를 시작할 질문을 선택하세요.',
    welcomeTitle: '오늘 무엇을 도와드릴까요?',
    welcomeBody: '저는 Campus Receiving & Distribution assistant입니다. 패키지, 우편, 배송, 사무용품 등에 대해 질문하세요.',
    inactivePrompt: '메시지를 보내기 전에 필요한 BYU-Hawaii 채팅 약관과 연락처 양식을 완료하세요.',
    inputPlaceholder: '패키지, 우편, 배송에 대해 질문... 또는 이미지 첨부',
    leadPlaceholder: '시작하려면 리드 정보를 완료하세요',
    endedPlaceholder: '이 채팅은 종료되었습니다',
    attachmentTitle: '이미지 첨부',
    basedOn: '답변은 BYUH Facilities Management 공식 콘텐츠를 기반으로 합니다.',
    suggestions: [
      '운영 시간은 어떻게 되나요?',
      '잉여 물품은 어떻게 요청하나요?',
      '패키지는 어떻게 보내나요?',
      '어떤 사무용품을 이용할 수 있나요?',
    ],
  },
};
const LEAD_CAPTURE_ACKNOWLEDGEMENT =
  'Thank you for understanding the BYU - Hawaii chatbot in terms of free of use and appropriate use of IT resources.';
const HONOR_CODE_WARNING_PREFIX = 'Warning: Inappropriate language or behavior detected.';

function messageText(message: { parts: Array<{ type: string; text?: string }> }) {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text ?? '')
    .join('');
}

function isHonorCodeWarningText(text: string) {
  return text.replace(/^#\s*/, '').startsWith(HONOR_CODE_WARNING_PREFIX);
}

function isLeadCaptureAcknowledgementText(text: string) {
  return text.trim().startsWith(LEAD_CAPTURE_ACKNOWLEDGEMENT);
}

function getUiCopy(language?: string | null) {
  if (language && language in UI_COPY) {
    return UI_COPY[language as keyof typeof UI_COPY];
  }

  return UI_COPY.English;
}

/**
 * Shared chatbot UI.
 *
 * `admin` toggles between the two presentations described by the product:
 *  - admin (full page, /admin_chatbot): shows every feature, including the
 *    Next.js dev-tools indicator and the full branded header.
 *  - client (default, embedded as an overlay widget): hides the dev-tools
 *    indicator and the header avatar/title/subtitle/menu chrome, since the
 *    overlay panel already supplies its own branding. All chat *functions*
 *    are identical between the two modes.
 */
export default function ChatApp({
  admin = false,
  adminEmail = null,
}: {
  admin?: boolean;
  adminEmail?: string | null;
}) {
  const hasMounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [inputText, setInputText] = useState('');
  const [pendingFiles, setPendingFiles] = useState<FileUIPart[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [leadContact, setLeadContact] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('');
  const [leadError, setLeadError] = useState<string | null>(null);
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const activeConvIdRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Keep ref in sync so the transport body function always has the latest value
  useEffect(() => { activeConvIdRef.current = activeConvId; }, [activeConvId]);

  // Create transport once; use ref for dynamic conversationId
  const transport = useMemo(
    () => new DefaultChatTransport({
      api: '/api/chat',
      body: () => ({ conversationId: activeConvId }),
    }),
    [activeConvId]
  );

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch('/api/conversations');
      if (res.ok) setConversations(await res.json());
    } catch {}
  }, []);

  const { messages, sendMessage, setMessages, status } = useChat({
    transport,
    onFinish: () => loadConversations(),
  });

  const isLoading = status === 'submitted' || status === 'streaming';
  const chatEndedByWarning = messages.some(
    (message) => message.role === 'assistant' && isHonorCodeWarningText(messageText(message))
  );
  const leadCaptureAcknowledgement = messages.length === 1
    && messages[0]?.role === 'assistant'
    && isLeadCaptureAcknowledgementText(messageText(messages[0]));
  const activeConversation = conversations.find((conv) => conv.id === activeConvId);
  const chatEnded = chatEndedByWarning || Boolean(activeConversation?.endedAt);
  const uiLanguage = activeConversation?.targetLanguage || targetLanguage || 'English';
  const copy = getUiCopy(uiLanguage);
  const suggestions = copy.suggestions;

  useEffect(() => {
    let ignore = false;

    async function loadInitialConversations() {
      try {
        const res = await fetch('/api/conversations');
        if (!ignore && res.ok) setConversations(await res.json());
      } catch {}
    }

    void loadInitialConversations();
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Client (overlay) mode: hide the Next.js dev-tools indicator. It is rendered
  // inside a <nextjs-portal> shadow root, so a normal stylesheet can't reach it;
  // inject a hide rule into the shadow root and keep watching since the portal
  // mounts asynchronously. Admin mode leaves the indicator visible.
  useEffect(() => {
    if (admin || typeof document === 'undefined') return;
    const hideBadge = () => {
      document.querySelectorAll('nextjs-portal').forEach((host) => {
        const root = (host as HTMLElement & { shadowRoot: ShadowRoot | null }).shadowRoot;
        if (!root || !root.querySelector('[data-next-badge-root]')) return;
        if (root.querySelector('#hide-dev-badge')) return;
        const style = document.createElement('style');
        style.id = 'hide-dev-badge';
        style.textContent = '[data-next-badge-root]{display:none !important;}';
        root.appendChild(style);
      });
    };
    hideBadge();
    const observer = new MutationObserver(hideBadge);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [admin]);

  async function submitLeadCapture(e: React.FormEvent) {
    e.preventDefault();
    setLeadError(null);
    const trimmedContact = leadContact.trim();
    if (!targetLanguage) {
      setLeadError('Select a response language to continue.');
      return;
    }
    if (!trimmedContact) {
      setLeadError(copy.contactError);
      return;
    }
    setLeadSubmitting(true);
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadContact: trimmedContact,
          targetLanguage,
          consentAccepted: true,
        }),
      });
      if (res.ok) {
        const conv = await res.json();
        activeConvIdRef.current = conv.id;
        setActiveConvId(conv.id);
        setLeadContact('');
        setTargetLanguage('');
        await loadConversations();
        const messagesRes = await fetch(`/api/messages?conversationId=${conv.id}`);
        if (messagesRes.ok) setMessages(await messagesRes.json());
      } else {
        const data = await res.json().catch(() => ({}));
        setLeadError(data.error ?? 'Unable to start the chat. Try again.');
      }
    } catch {
      setLeadError('Unable to start the chat. Try again.');
    } finally {
      setLeadSubmitting(false);
    }
  }

  async function createConversation() {
    activeConvIdRef.current = null;
    setActiveConvId(null);
    setMessages([]);
    setInputText('');
    setPendingFiles([]);
    setAttachmentError(null);
    setLeadError(null);
    setLeadContact('');
    setTargetLanguage('');
    setSidebarOpen(false);
  }

  async function deleteConversation(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
      if (!res.ok) return;
      if (activeConvIdRef.current === id) {
        activeConvIdRef.current = null;
        setActiveConvId(null);
        setMessages([]);
      }
      setConversations((prev) => prev.filter((conv) => conv.id !== id));
      await loadConversations();
    } catch {}
  }

  async function endConversation() {
    const conversationId = activeConvIdRef.current;
    if (!conversationId || chatEnded) return;

    try {
      const res = await fetch(`/api/conversations/${conversationId}`, { method: 'PATCH' });
      if (!res.ok) return;
      const updated = await res.json();
      setConversations((prev) =>
        prev.map((conv) => (conv.id === conversationId ? { ...conv, endedAt: updated.endedAt } : conv))
      );
      await loadConversations();
      createConversation();
    } catch {}
  }

  async function selectConversation(id: string) {
    activeConvIdRef.current = id;
    setActiveConvId(id);
    setSidebarOpen(false);
    try {
      const res = await fetch(`/api/messages?conversationId=${id}`);
      if (res.ok) setMessages(await res.json());
      else setMessages([]);
    } catch { setMessages([]); }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setAttachmentError(null);
    const files = Array.from(e.target.files ?? []);
    if (pendingFiles.length + files.length > MAX_ATTACHMENTS) {
      setAttachmentError(`Attach no more than ${MAX_ATTACHMENTS} images at a time.`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    for (const file of files) {
      const scan = await scanBrowserFile(file);
      if (!scan.safe) {
        setAttachmentError(scan.reason ?? 'Attachment blocked by security policy.');
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
    }

    const parts = await convertFileListToFileUIParts(e.target.files ?? undefined);
    setPendingFiles((prev) => [...prev, ...parts]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function removeFile(index: number) {
    setAttachmentError(null);
    setPendingFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!inputText.trim() && pendingFiles.length === 0) return;
    if (isLoading) return;
    if (chatEnded) return;
    if (!activeConvIdRef.current) {
      setLeadError('Complete the chat terms and contact form before sending a message.');
      return;
    }
    sendMessage({ text: inputText.trim(), files: pendingFiles });
    setInputText('');
    setPendingFiles([]);
    setAttachmentError(null);
  }

  async function sendSuggestion(text: string) {
    if (!activeConvIdRef.current) return;
    if (chatEnded) return;
    sendMessage({ text });
  }

  if (!hasMounted) {
    return (
      <div className="flex h-full overflow-hidden bg-gray-50">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col bg-[#9E1B34] text-white md:flex md:relative">
          <div className="flex items-center justify-between p-4 border-b border-white/20">
            <span className="font-semibold text-sm tracking-wide uppercase">Conversations</span>
          </div>
          <div className="p-3">
            <div className="h-9 rounded-lg bg-[#BA0C2F]" />
          </div>
        </aside>
        <div className="flex flex-col flex-1 min-w-0">
          <header className="h-12 bg-[#BA0C2F] shadow-md shrink-0" />
          <div className="flex-1 overflow-y-auto px-4 py-6">
            <div className="flex items-center justify-center min-h-full">
              <div className="w-full max-w-2xl bg-white border border-gray-200 shadow-sm rounded-lg px-6 py-6 space-y-5">
                <div className="h-6 w-40 rounded bg-gray-200" />
                <div className="h-4 w-full rounded bg-gray-100" />
                <div className="h-11 w-full rounded-lg bg-gray-100" />
                <div className="h-11 w-full rounded-lg bg-gray-200" />
              </div>
            </div>
          </div>
          <div className="shrink-0 border-t border-gray-200 bg-white px-4 py-4">
            <div className="flex items-end gap-2 max-w-3xl mx-auto">
              <div className="h-11 w-11 rounded-xl bg-gray-100" />
              <div className="h-11 flex-1 rounded-xl bg-gray-100" />
              <div className="h-11 w-11 rounded-xl bg-gray-200" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full overflow-hidden bg-gray-50">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-30 w-72 flex flex-col bg-[#9E1B34] text-white transform transition-transform duration-300 md:relative md:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between p-4 border-b border-white/20">
          <span className="font-semibold text-sm tracking-wide uppercase">Conversations</span>
          <button onClick={() => setSidebarOpen(false)} className="md:hidden p-1 rounded hover:bg-white/10">
            <X size={18} />
          </button>
        </div>
        <div className="p-3">
          <button
            onClick={createConversation}
            className="flex items-center gap-2 w-full px-4 py-2 rounded-lg bg-[#BA0C2F] hover:bg-[#a00a28] text-white text-sm font-medium transition-colors"
          >
            <Plus size={16} /> New Chat
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-1">
          {conversations.length === 0 ? (
            <p className="text-xs text-white/50 px-2 py-4 text-center">No conversations yet</p>
          ) : conversations.map((conv) => (
            <div
              key={conv.id}
              onClick={() => selectConversation(conv.id)}
              className={`group flex items-center justify-between w-full px-3 py-2.5 rounded-lg text-left text-sm transition-colors cursor-pointer ${activeConvId === conv.id ? 'bg-white/20 text-white' : 'text-white/80 hover:bg-white/10'}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare size={14} className="shrink-0 opacity-70" />
                <span className="truncate">{conv.title}</span>
                {conv.endedAt && (
                  <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white/70">
                    Ended
                  </span>
                )}
              </div>
              <button
                onClick={(e) => deleteConversation(conv.id, e)}
                aria-label={`Delete conversation ${conv.title}`}
                className="shrink-0 ml-1 p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-white/20 transition-all"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </nav>
      </aside>

      {/* Main */}
      <div className="flex flex-col flex-1 min-w-0">
        {/* Header */}
        <header className="flex items-center gap-3 px-4 py-3 bg-[#BA0C2F] text-white shadow-md shrink-0">
          {/* Menu, avatar, title and subtitle only render in admin/full-page mode. */}
          {admin && (
            <>
              <button onClick={() => setSidebarOpen(true)} className="md:hidden p-1.5 rounded hover:bg-white/10">
                <Menu size={20} />
              </button>
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center text-xs font-bold shrink-0">
                BYU-H
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="font-semibold text-base leading-tight">BYU - Hawaii Chatbot</h1>
                <p className="text-xs text-white/70">Following the CES Honor Code</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {adminEmail && (
                  <span className="hidden sm:inline text-xs text-white/80 max-w-[180px] truncate" title={adminEmail}>
                    {adminEmail}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => signOut({ callbackUrl: '/admin_chatbot' })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20"
                >
                  <LogOut size={14} /> Sign out
                </button>
              </div>
            </>
          )}
          {activeConvId && (
            <button
              type="button"
              onClick={chatEnded ? createConversation : endConversation}
              className="ml-auto inline-flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogOut size={15} />
              {chatEnded ? 'Start New Chat' : 'End Chat'}
            </button>
          )}
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          {!activeConvId ? (
            <div className="flex items-center justify-center min-h-full">
              <form
                onSubmit={submitLeadCapture}
                className="w-full max-w-2xl bg-white border border-gray-200 shadow-sm rounded-lg px-6 py-6 space-y-5"
              >
                <div>
                  <h2 className="text-xl font-bold text-[#002E5D]">{copy.beforeStart}</h2>
                  <p className="mt-2 text-sm text-gray-600">
                    {copy.intro}
                  </p>
                </div>

                <label className="block">
                  <span className="text-sm font-semibold text-gray-700">{copy.languageLabel}</span>
                  <select
                    value={targetLanguage}
                    onChange={(e) => {
                      setTargetLanguage(e.target.value);
                      setLeadError(null);
                    }}
                    className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#BA0C2F] focus:border-transparent"
                  >
                    <option value="">{copy.languagePlaceholder}</option>
                    {LANGUAGE_OPTIONS.map((option) => (
                      <option key={option.label} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-2 text-xs text-gray-500">
                    {copy.languageHelp}
                  </p>
                </label>

                {targetLanguage && (
                  <>
                    <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700 space-y-3">
                      <p>{copy.terms1}</p>
                      <p>{copy.terms2}</p>
                      <p>{copy.terms3}</p>
                      <a
                        href="https://honorcode.byuh.edu/ces-honor-code"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex text-[#946F0A] font-semibold hover:underline"
                      >
                        {copy.honorCode}
                      </a>
                    </div>

                    <label className="block">
                      <span className="text-sm font-semibold text-gray-700">{copy.contactLabel}</span>
                      <input
                        value={leadContact}
                        onChange={(e) => setLeadContact(e.target.value)}
                        placeholder={copy.contactPlaceholder}
                        className="mt-2 w-full rounded-lg border border-gray-200 px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#BA0C2F] focus:border-transparent"
                      />
                    </label>
                  </>
                )}

                {leadError && (
                  <p className="text-sm font-semibold text-[#BA0C2F]">{leadError}</p>
                )}

                <button
                  type="submit"
                  disabled={leadSubmitting || !targetLanguage}
                  className="w-full rounded-lg bg-[#BA0C2F] px-4 py-3 text-sm font-semibold text-white hover:bg-[#9E1B34] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {leadSubmitting ? copy.startingButton : copy.startButton}
                </button>
              </form>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full max-w-2xl mx-auto text-center gap-6">
              <div className="w-16 h-16 rounded-full bg-[#BA0C2F] flex items-center justify-center text-white text-xl font-bold shadow-lg">
                R&D
              </div>
              <div>
                <h2 className="text-2xl font-bold text-[#002E5D] mb-2">{copy.welcomeTitle}</h2>
                <p className="text-gray-500 text-sm max-w-sm">
                  {copy.welcomeBody}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => sendSuggestion(s)}
                    className="px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm text-gray-700 hover:border-[#BA0C2F] hover:text-[#BA0C2F] hover:shadow-sm transition-all text-left"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-6">
              {messages.map((message) => (
                <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {message.role === 'assistant' && (
                    <div className="w-7 h-7 rounded-full bg-[#BA0C2F] flex items-center justify-center text-white text-xs font-bold mr-3 mt-1 shrink-0">
                      AI
                    </div>
                  )}
                  <div className={`max-w-[80%] rounded-2xl px-4 py-3 ${message.role === 'user' ? 'bg-[#BA0C2F] text-white rounded-tr-sm' : isHonorCodeWarningText(messageText(message)) ? 'bg-red-50 text-red-800 shadow-sm border-2 border-red-600 rounded-tl-sm' : 'bg-white text-gray-800 shadow-sm border border-gray-100 rounded-tl-sm'}`}>
                    {message.role === 'assistant' ? (
                      <div className={`${isHonorCodeWarningText(messageText(message)) ? 'prose prose-lg max-w-none font-bold prose-a:text-red-800 prose-headings:text-red-800 prose-strong:text-red-800' : 'prose prose-sm max-w-none prose-a:text-[#946F0A] prose-headings:text-[#002E5D]'}`}>
                        {message.parts.map((part, i) =>
                          part.type === 'text'
                            ? <ReactMarkdown key={i} remarkPlugins={[remarkGfm]}>{part.text}</ReactMarkdown>
                            : null
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {message.parts.map((part, i) => {
                          if (part.type === 'text' && part.text) {
                            return <p key={i} className="text-sm leading-relaxed">{part.text}</p>;
                          }
                          if (part.type === 'file' && (part as FileUIPart).mediaType.startsWith('image/')) {
                            return (
                              <img
                                key={i}
                                src={(part as FileUIPart).url}
                                alt={(part as FileUIPart).filename ?? 'Attached image'}
                                className="max-w-xs rounded-lg border border-white/20"
                              />
                            );
                          }
                          return null;
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Typing indicator */}
              {isLoading && (
                <div className="flex justify-start">
                  <div className="w-7 h-7 rounded-full bg-[#BA0C2F] flex items-center justify-center text-white text-xs font-bold mr-3 shrink-0">
                    AI
                  </div>
                  <div className="bg-white rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm border border-gray-100">
                    <div className="flex gap-1 items-center h-5">
                      <span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce [animation-delay:0ms]" />
                      <span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce [animation-delay:150ms]" />
                      <span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce [animation-delay:300ms]" />
                    </div>
                  </div>
                </div>
              )}
              {leadCaptureAcknowledgement && (
                <div className="rounded-xl border border-gray-200 bg-white px-4 py-4 shadow-sm">
                  <div className="mb-3">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-[#002E5D]">
                      {copy.commonQuestionsTitle}
                    </h3>
                    <p className="text-sm text-gray-500">
                      {copy.commonQuestionsHelp}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        onClick={() => sendSuggestion(s)}
                        className="px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 text-sm text-gray-700 hover:border-[#BA0C2F] hover:text-[#BA0C2F] hover:bg-white transition-all text-left"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Input */}
        <div className="shrink-0 border-t border-gray-200 bg-white px-4 py-4">
          {/* Image previews */}
          {pendingFiles.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3 max-w-3xl mx-auto">
              {pendingFiles.map((file, i) => (
                <div key={i} className="relative group">
                  <img
                    src={file.url}
                    alt={file.filename ?? 'Attachment'}
                    className="h-16 w-16 object-cover rounded-lg border border-gray-200"
                  />
                  <button
                    type="button"
                    onClick={() => removeFile(i)}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-gray-700 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {attachmentError && (
            <p className="max-w-3xl mx-auto mb-3 text-sm text-[#BA0C2F]">
              {attachmentError}
            </p>
          )}
          {chatEnded && (
            <div className="max-w-3xl mx-auto mb-3 flex flex-col items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
              <p className="text-base font-bold text-red-700">
                {chatEndedByWarning
                  ? 'This chat has ended due to inappropriate language or behavior. Start a new chat only when you are ready to continue professionally.'
                  : 'This chat has ended. Start a new chat to send another message.'}
              </p>
              <button
                type="button"
                onClick={createConversation}
                className="inline-flex items-center gap-2 rounded-lg bg-[#BA0C2F] px-3 py-2 text-sm font-semibold text-white hover:bg-[#9E1B34]"
              >
                <Plus size={14} />
                Start New Chat
              </button>
            </div>
          )}
          {!activeConvId && (
            <p className="max-w-3xl mx-auto mb-3 text-sm font-semibold text-[#BA0C2F]">
              {copy.inactivePrompt}
            </p>
          )}
          <form onSubmit={handleFormSubmit} className="flex items-end gap-2 max-w-3xl mx-auto">
            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />
            {/* Attach button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoading || chatEnded || !activeConvId}
              className="shrink-0 flex items-center justify-center w-11 h-11 rounded-xl border border-gray-200 text-gray-500 hover:border-[#BA0C2F] hover:text-[#BA0C2F] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              title={copy.attachmentTitle}
            >
              <Paperclip size={18} />
            </button>
            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={!activeConvId ? copy.leadPlaceholder : chatEnded ? copy.endedPlaceholder : copy.inputPlaceholder}
              rows={1}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleFormSubmit(e as unknown as React.FormEvent);
                }
              }}
              disabled={chatEnded || !activeConvId}
              className="flex-1 resize-none rounded-xl border border-gray-200 px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#BA0C2F] focus:border-transparent transition-shadow disabled:bg-gray-100 disabled:cursor-not-allowed"
            />
            <button
              type="submit"
              disabled={(!inputText.trim() && pendingFiles.length === 0) || isLoading || chatEnded || !activeConvId}
              className="shrink-0 flex items-center justify-center w-11 h-11 rounded-xl bg-[#BA0C2F] text-white hover:bg-[#9E1B34] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Send size={18} />
            </button>
          </form>
          <p className="text-center text-xs text-gray-400 mt-2">
            {copy.basedOn}
          </p>
        </div>
      </div>
    </div>
  );
}
