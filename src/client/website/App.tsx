import { Bot, ChevronRight, Globe, Network, Rocket, Shield, Zap } from 'lucide-react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { getWebsiteConfig } from './config';

export function App() {
  const { lilkaAppUrl } = getWebsiteConfig();

  return (
    <div className="min-h-screen bg-bg text-fg font-sans flex flex-col">
      <Header lilkaAppUrl={lilkaAppUrl} />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<Home lilkaAppUrl={lilkaAppUrl} />} />
          <Route path="/sobre" element={<About />} />
          <Route path="/precos" element={<Pricing lilkaAppUrl={lilkaAppUrl} />} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}

type AppLinkProps = {
  lilkaAppUrl: string;
};

function Header({ lilkaAppUrl }: AppLinkProps) {
  const location = useLocation();
  const isActive = (path: string) => location.pathname === path;

  return (
    <header className="sticky top-0 z-50 bg-black/80 backdrop-blur-md border-b border-white/10">
      <nav className="max-w-7xl mx-auto px-6 py-4 flex justify-between items-center">
        <Link to="/" className="flex items-center gap-2 group">
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center">
            <Bot className="w-5 h-5 text-black" />
          </div>
          <span className="font-display font-bold text-2xl tracking-tight group-hover:text-primary transition-colors">Lilka</span>
        </Link>
        <ul className="hidden md:flex items-center space-x-8 text-sm font-medium text-fg-muted">
          <li>
            <Link to="/" className={`hover:text-fg transition-colors ${isActive('/') ? 'text-primary' : ''}`}>
              Início
            </Link>
          </li>
          <li>
            <Link to="/sobre" className={`hover:text-fg transition-colors ${isActive('/sobre') ? 'text-primary' : ''}`}>
              Sobre
            </Link>
          </li>
          <li>
            <Link to="/precos" className={`hover:text-fg transition-colors ${isActive('/precos') ? 'text-primary' : ''}`}>
              Preços
            </Link>
          </li>
        </ul>
        <div className="flex items-center gap-4">
          <a href={lilkaAppUrl} className="hidden md:block text-sm font-medium text-fg-muted hover:text-fg transition-colors">
            Login
          </a>
          <a
            href={lilkaAppUrl}
            className="px-4 py-2 bg-white text-black text-sm font-medium rounded-md hover:bg-gray-200 transition-colors flex items-center gap-2"
          >
            Acessar App <ChevronRight className="w-4 h-4" />
          </a>
        </div>
      </nav>
    </header>
  );
}

function Home({ lilkaAppUrl }: AppLinkProps) {
  return (
    <div className="space-y-32 py-16">
      <section className="max-w-7xl mx-auto px-6 pt-20 pb-16 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-sm text-primary mb-8">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />O futuro da automação inteligente
        </div>
        <h1 className="text-6xl md:text-8xl font-display leading-[1.1] mb-8">
          Orquestre seus <br />
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-amber-300">Agentes de IA</span>
        </h1>
        <p className="text-xl text-fg-muted max-w-2xl mx-auto mb-10 leading-relaxed">
          Lilka é a plataforma definitiva para criar, gerenciar e evoluir agências de IA. Automatize workflows complexos e integre agentes em um marketplace em
          expansão.
        </p>
        <div className="flex items-center justify-center gap-4">
          <a
            href={lilkaAppUrl}
            className="px-8 py-4 bg-primary text-black font-semibold rounded-lg hover:bg-orange-600 transition-colors flex items-center gap-2 text-lg"
          >
            Começar Gratuitamente <Rocket className="w-5 h-5" />
          </a>
          <Link to="/sobre" className="px-8 py-4 bg-surface border border-white/10 rounded-lg hover:bg-white/5 transition-colors font-medium text-lg">
            Saber Mais
          </Link>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-6">
        <div className="grid md:grid-cols-3 gap-8">
          <div className="p-8 rounded-2xl bg-surface border border-white/5 hover:border-primary/50 transition-colors">
            <Network className="w-10 h-10 text-primary mb-6" />
            <h3 className="text-2xl font-display mb-4">Agências Inteligentes</h3>
            <p className="text-fg-muted leading-relaxed">
              Crie estruturas organizacionais completas com agentes especializados trabalhando em conjunto para resolver problemas complexos.
            </p>
          </div>
          <div className="p-8 rounded-2xl bg-surface border border-white/5 hover:border-primary/50 transition-colors">
            <Zap className="w-10 h-10 text-primary mb-6" />
            <h3 className="text-2xl font-display mb-4">Workflows Dinâmicos</h3>
            <p className="text-fg-muted leading-relaxed">
              Defina triggers, encadeie tasks e observe seus agentes executarem processos inteiros de forma autônoma e eficiente.
            </p>
          </div>
          <div className="p-8 rounded-2xl bg-surface border border-white/5 hover:border-primary/50 transition-colors">
            <Globe className="w-10 h-10 text-primary mb-6" />
            <h3 className="text-2xl font-display mb-4">Marketplace Global</h3>
            <p className="text-fg-muted leading-relaxed">
              Comercialize seus melhores agentes e agências, ou encontre soluções prontas criadas pela nossa comunidade de desenvolvedores.
            </p>
          </div>
        </div>
      </section>

      <section className="max-w-4xl mx-auto px-6 text-center pb-20">
        <div className="p-12 rounded-3xl bg-gradient-to-b from-surface to-black border border-white/10 relative overflow-hidden">
          <div className="absolute inset-0 bg-primary/5 blur-3xl rounded-full" />
          <h2 className="text-4xl font-display mb-6 relative z-10">Pronto para a evolução agêntica?</h2>
          <p className="text-fg-muted mb-8 relative z-10 text-lg max-w-xl mx-auto">
            Junte-se à revolução da IA. Crie sua primeira agência em menos de 5 minutos e veja a mágica acontecer.
          </p>
          <a
            href={lilkaAppUrl}
            className="relative z-10 inline-flex px-8 py-4 bg-white text-black font-semibold rounded-lg hover:bg-gray-200 transition-colors items-center gap-2"
          >
            Criar minha conta
          </a>
        </div>
      </section>
    </div>
  );
}

function About() {
  return (
    <div className="max-w-4xl mx-auto px-6 py-24 space-y-16">
      <div className="space-y-6 text-center">
        <h1 className="text-5xl md:text-6xl font-display">Sobre a Lilka</h1>
        <p className="text-xl text-fg-muted max-w-2xl mx-auto">
          Nascemos com a missão de democratizar e organizar o acesso à Inteligência Artificial agêntica.
        </p>
      </div>

      <div className="prose prose-invert prose-lg mx-auto">
        <p className="text-fg-muted leading-relaxed mb-6">
          Acreditamos que o futuro do software não é apenas sobre ferramentas que usamos, mas sobre entidades que colaboram conosco. A Lilka foi desenhada para
          ser o ecossistema central onde essa colaboração floresce.
        </p>
        <div className="grid sm:grid-cols-2 gap-8 my-12">
          <div className="bg-surface p-6 rounded-xl border border-white/5">
            <Shield className="w-8 h-8 text-primary mb-4" />
            <h3 className="text-xl font-display mb-2">Controle e Segurança</h3>
            <p className="text-sm text-fg-muted">Damos a você o controle total sobre como, quando e por que seus agentes agem. A orquestração é sua.</p>
          </div>
          <div className="bg-surface p-6 rounded-xl border border-white/5">
            <Network className="w-8 h-8 text-primary mb-4" />
            <h3 className="text-xl font-display mb-2">Evolução em Rede</h3>
            <p className="text-sm text-fg-muted">
              Através do nosso marketplace, a inteligência é compartilhada. Um agente treinado hoje ajuda uma agência inteira amanhã.
            </p>
          </div>
        </div>
        <h2 className="text-3xl font-display mt-12 mb-6">O que é uma Agência de IA?</h2>
        <p className="text-fg-muted leading-relaxed">
          Na Lilka, uma agência não é apenas um agrupamento de bots. É uma orquestração sofisticada de agentes especializados, fluxos de trabalho (workflows),
          tarefas (tasks) e gatilhos (triggers) que operam de maneira autônoma para atingir objetivos complexos. Você define as regras, e a agência executa.
        </p>
      </div>
    </div>
  );
}

function Pricing({ lilkaAppUrl }: AppLinkProps) {
  return (
    <div className="max-w-6xl mx-auto px-6 py-24 space-y-16">
      <div className="space-y-6 text-center">
        <h1 className="text-5xl md:text-6xl font-display">Planos Simples e Escaláveis</h1>
        <p className="text-xl text-fg-muted max-w-2xl mx-auto">Escolha o plano ideal para o tamanho da sua operação agêntica.</p>
      </div>

      <div className="grid md:grid-cols-3 gap-8 pt-8">
        <div className="p-8 rounded-2xl bg-surface border border-white/5 flex flex-col">
          <h3 className="text-2xl font-display mb-2">Iniciante</h3>
          <p className="text-fg-muted text-sm mb-6">Para explorar o mundo dos agentes.</p>
          <div className="text-4xl font-bold mb-8">Grátis</div>
          <ul className="space-y-4 mb-8 flex-1 text-sm text-fg-muted">
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> 1 Agência
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Até 3 Agentes
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Workflows básicos
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Acesso ao Marketplace
            </li>
          </ul>
          <a href={lilkaAppUrl} className="w-full py-3 text-center bg-white/5 hover:bg-white/10 rounded-lg transition-colors text-sm font-medium">
            Começar Agora
          </a>
        </div>

        <div className="p-8 rounded-2xl bg-surface border border-primary relative flex flex-col shadow-[0_0_30px_rgba(255,107,26,0.15)] transform md:-translate-y-4">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-primary text-black text-xs font-bold px-3 py-1 rounded-full">
            MAIS POPULAR
          </div>
          <h3 className="text-2xl font-display mb-2">Profissional</h3>
          <p className="text-fg-muted text-sm mb-6">Para times e automações avançadas.</p>
          <div className="text-4xl font-bold mb-8">
            R$ 97<span className="text-lg text-fg-muted font-normal">/mês</span>
          </div>
          <ul className="space-y-4 mb-8 flex-1 text-sm text-fg-muted">
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Agências ilimitadas
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Agentes ilimitados
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Triggers avançados
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Vender no Marketplace
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Suporte prioritário
            </li>
          </ul>
          <a
            href={lilkaAppUrl}
            className="w-full py-3 text-center bg-primary text-black hover:bg-orange-600 rounded-lg transition-colors text-sm font-semibold"
          >
            Assinar Pro
          </a>
        </div>

        <div className="p-8 rounded-2xl bg-surface border border-white/5 flex flex-col">
          <h3 className="text-2xl font-display mb-2">Enterprise</h3>
          <p className="text-fg-muted text-sm mb-6">Para operações de grande escala.</p>
          <div className="text-4xl font-bold mb-8">Sob consulta</div>
          <ul className="space-y-4 mb-8 flex-1 text-sm text-fg-muted">
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Tudo do plano Pro
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Modelos de IA dedicados
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> SLA garantido
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Integrações on-premise
            </li>
            <li className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-primary" /> Gerente de conta
            </li>
          </ul>
          <a href="mailto:contato@lilka.com" className="w-full py-3 text-center bg-white/5 hover:bg-white/10 rounded-lg transition-colors text-sm font-medium">
            Falar com Vendas
          </a>
        </div>
      </div>
    </div>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/10 bg-black pt-16 pb-8">
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-16">
          <div className="col-span-2">
            <div className="flex items-center gap-2 mb-4">
              <Bot className="w-6 h-6 text-primary" />
              <span className="font-display font-bold text-xl">Lilka</span>
            </div>
            <p className="text-fg-muted text-sm max-w-sm">Construindo a fundação para a próxima geração de software colaborativo guiado por IA.</p>
          </div>
          <div>
            <h4 className="font-medium mb-4">Produto</h4>
            <ul className="space-y-2 text-sm text-fg-muted">
              <li>
                <Link to="/" className="hover:text-primary transition-colors">
                  Agências
                </Link>
              </li>
              <li>
                <Link to="/" className="hover:text-primary transition-colors">
                  Workflows
                </Link>
              </li>
              <li>
                <Link to="/" className="hover:text-primary transition-colors">
                  Marketplace
                </Link>
              </li>
              <li>
                <Link to="/precos" className="hover:text-primary transition-colors">
                  Preços
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <h4 className="font-medium mb-4">Empresa</h4>
            <ul className="space-y-2 text-sm text-fg-muted">
              <li>
                <Link to="/sobre" className="hover:text-primary transition-colors">
                  Sobre nós
                </Link>
              </li>
              <li>
                <span className="hover:text-primary transition-colors cursor-default">Blog</span>
              </li>
              <li>
                <span className="hover:text-primary transition-colors cursor-default">Carreiras</span>
              </li>
              <li>
                <span className="hover:text-primary transition-colors cursor-default">Contato</span>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10 pt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-fg-muted">
          <div>&copy; {new Date().getFullYear()} Lilka. Todos os direitos reservados.</div>
          <div className="flex space-x-6">
            <span className="hover:text-white transition-colors cursor-default">Termos</span>
            <span className="hover:text-white transition-colors cursor-default">Privacidade</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
