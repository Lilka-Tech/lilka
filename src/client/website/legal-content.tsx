import type { ReactNode } from 'react';

export const legalVersion = '7 de setembro de 2026';
export const privacyContactEmail = 'contact@lilka.tech';
export const supportEmail = 'support@lilka.tech';

export type LegalKind = 'privacy' | 'retention' | 'terms';

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

export interface LegalDocument {
  kind: LegalKind;
  eyebrow: string;
  title: string;
  intro: string;
  summary: string[];
  sections: LegalSection[];
}

const relatedLinks: Record<LegalKind, Array<{ kind: LegalKind; label: string; description: string }>> = {
  privacy: [
    { kind: 'retention', label: 'Retenção de dados', description: 'Prazos, exportação e exclusão' },
    { kind: 'terms', label: 'Termos de uso', description: 'Regras para Desktop, Cloud e Marketplace' },
  ],
  retention: [
    { kind: 'privacy', label: 'Privacidade', description: 'Quais dados tratamos e por quê' },
    { kind: 'terms', label: 'Termos de uso', description: 'Obrigações e limites de responsabilidade' },
  ],
  terms: [
    { kind: 'privacy', label: 'Privacidade', description: 'Tratamento de dados pessoais e técnicos' },
    { kind: 'retention', label: 'Retenção de dados', description: 'Por quanto tempo mantemos registros' },
  ],
};

export function legalRelatedLinks(kind: LegalKind) {
  return relatedLinks[kind];
}

function retentionTable() {
  return (
    <div className="legal-table-wrap">
      <table className="legal-table">
        <thead>
          <tr>
            <th>Categoria</th>
            <th>Onde fica</th>
            <th>Prazo padrão</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Projetos, conversas, memórias e configuração de agentes</td>
            <td>Dispositivo local (Lilka Desktop)</td>
            <td>Enquanto você mantiver os dados no aparelho</td>
          </tr>
          <tr>
            <td>Pastas de trabalho e arquivos do projeto</td>
            <td>Seu filesystem local</td>
            <td>Sob seu controle — o Lilka não apaga pastas do projeto automaticamente</td>
          </tr>
          <tr>
            <td>Runs, logs, artefatos e payloads de webhook</td>
            <td>Lilka Cloud</td>
            <td>Até 30 dias (configurável por endpoint, máx. 365 dias)</td>
          </tr>
          <tr>
            <td>Metadados de conta, organização e autenticação</td>
            <td>Serviços Lilka</td>
            <td>Enquanto a conta estiver ativa + período de encerramento</td>
          </tr>
          <tr>
            <td>Registros de cobrança, antifraude e auditoria</td>
            <td>Serviços Lilka / processadores de pagamento</td>
            <td>Conforme exigência legal e contábil aplicável</td>
          </tr>
          <tr>
            <td>Tickets de suporte</td>
            <td>Serviços Lilka</td>
            <td>Até 24 meses após o encerramento do ticket</td>
          </tr>
          <tr>
            <td>Registros sob retenção legal (legal hold)</td>
            <td>Lilka Cloud</td>
            <td>Até a liberação do hold ou expiração definida</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export const legalDocuments: Record<LegalKind, LegalDocument> = {
  privacy: {
    kind: 'privacy',
    eyebrow: 'Política de privacidade',
    title: 'Privacidade no Lilka',
    intro:
      'O Lilka é um workspace local-first para construir, operar e compartilhar agentes de IA. Esta política descreve quais dados tratamos, em quais superfícies (Desktop, Cloud e site) e quais controles você tem.',
    summary: [
      'Projetos usados apenas no Desktop permanecem predominantemente no seu dispositivo.',
      'Prompts e entradas podem ser enviados ao provedor de IA ou ACP que você escolher.',
      'Workloads no Lilka Cloud seguem isolamento por tenant, retenção configurável e controles de exclusão.',
      'Não vendemos dados pessoais. Compartilhamos informações apenas para operar o serviço ou cumprir a lei.',
    ],
    sections: [
      {
        id: 'contribuicoes',
        title: 'Contribuições e dados públicos',
        body: (
          <>
            <p>
              O fluxo de contribuição usa sua conta GitHub para registrar publicamente nome informado, usuário, PR, data, versão do acordo e hash do documento.
              A página local de preparação não envia nem armazena seu nome em nossos servidores; o comentário é publicado por você no GitHub. Os perfis públicos
              de colaboradores podem ser exibidos no site. Não publique dados sigilosos na declaração. Fontes do site são servidas pelo próprio Lilka, sem
              solicitação ao Google Fonts.
            </p>
            <p>
              <a href="/contribute">Leia o acordo de contribuição</a> · <a href="/contributors">Créditos do projeto</a>
            </p>
          </>
        ),
      },
      {
        id: 'escopo',
        title: '1. Escopo e controlador',
        body: (
          <>
            <p>
              Esta política aplica-se ao site lilka.tech, ao Lilka Desktop, aos serviços Lilka Cloud (beta), webhooks, marketplace e comunicações de suporte
              relacionadas.
            </p>
            <p>
              Para fins da LGPD, o controlador é a Lilka Tech. Dúvidas e solicitações de titulares podem ser enviadas para{' '}
              <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a>.
            </p>
          </>
        ),
      },
      {
        id: 'superficies',
        title: '2. Superfícies do produto',
        body: (
          <>
            <p>
              <strong>Lilka Desktop</strong> armazena projetos, agentes, agências, memórias, conversas e configurações principalmente no dispositivo local
              (incluindo banco SQLite em <code>~/.lilka/</code> e pastas de projeto que você indicar).
            </p>
            <p>
              <strong>Work e Harness</strong> organizam conversas, arquivos, alterações e recursos compartilhados do projeto. O compartilhamento de harness via
              Git replica apenas o que você publicar — credenciais, providers e paths locais permanecem privados.
            </p>
            <p>
              <strong>Lilka Cloud</strong> processa workloads autorizados (runs, webhooks, schedules, artefatos e logs) em infraestrutura gerenciada, com
              segregação por tenant.
            </p>
            <p>
              <strong>Marketplace</strong> exibe metadados públicos de pacotes (nome, descrição, fluxo resumido). Instalação local não expõe prompts internos,
              skills proprietárias ou segredos do pacote.
            </p>
          </>
        ),
      },
      {
        id: 'dados',
        title: '3. Dados que podemos tratar',
        body: (
          <>
            <ul className="legal-list">
              <li>
                <strong>Conta e organização:</strong> nome, e-mail, identificadores de tenant, preferências e registros de autenticação.
              </li>
              <li>
                <strong>Configuração de agentes:</strong> prompts, instruções, skills, tools, permissões, triggers e estrutura de agências.
              </li>
              <li>
                <strong>Execução:</strong> mensagens, tool calls, traces, journals, diffs e metadados de tasks.
              </li>
              <li>
                <strong>Memória:</strong> entradas com escopo <em>user</em>, <em>project</em>, <em>agency</em> ou <em>agent</em>, conforme políticas visíveis no
                produto.
              </li>
              <li>
                <strong>Projeto:</strong> caminhos locais, repositórios Git vinculados, comandos e metadados de harness — não o conteúdo completo dos seus
                arquivos, salvo quando um agente ou workload acessa explicitamente.
              </li>
              <li>
                <strong>Cloud:</strong> payloads de webhook, runs, logs, artefatos e configurações de endpoint.
              </li>
              <li>
                <strong>Cobrança e suporte:</strong> plano contratado, faturas, comunicações e registros de atendimento.
              </li>
              <li>
                <strong>Telemetria técnica:</strong> erros, latência, versão do app e eventos agregados de uso para diagnóstico e segurança.
              </li>
            </ul>
            <p>Credenciais de providers (API keys, OAuth) e segredos de integração são armazenados com segregação e não devem aparecer em logs operacionais.</p>
          </>
        ),
      },
      {
        id: 'provedores',
        title: '4. Provedores de IA e integrações',
        body: (
          <>
            <p>
              Você escolhe modelos, providers e agentes ACP. Quando um agente executa, prompts, contexto selecionado e anexos necessários podem ser transmitidos
              ao provedor configurado, que trata os dados conforme seus próprios termos.
            </p>
            <p>
              Integrações MCP, plugins e serviços de terceiros seguem as políticas dos respectivos fornecedores. Revise permissões de tools antes de concedê-las
              a um agente.
            </p>
          </>
        ),
      },
      {
        id: 'finalidades',
        title: '5. Finalidades e bases legais',
        body: (
          <ul className="legal-list">
            <li>Autenticar usuários e administrar organizações (execução de contrato).</li>
            <li>Executar agentes, agências, triggers e workloads solicitados (execução de contrato).</li>
            <li>Medir quotas, prevenir abuso e proteger a plataforma (legítimo interesse e segurança).</li>
            <li>Processar pagamentos e emitir registros fiscais (execução de contrato e obrigação legal).</li>
            <li>Diagnosticar falhas, melhorar confiabilidade e prestar suporte (legítimo interesse).</li>
            <li>Cumprir obrigações legais, ordens judiciais e requisições de autoridades.</li>
          </ul>
        ),
      },
      {
        id: 'compartilhamento',
        title: '6. Compartilhamento',
        body: (
          <>
            <p>Podemos compartilhar dados com:</p>
            <ul className="legal-list">
              <li>Provedores de IA, ACP e MCP escolhidos por você.</li>
              <li>Fornecedores de infraestrutura, armazenamento, observabilidade e pagamentos, sob contrato e acesso mínimo.</li>
              <li>Consultores e assessores jurídicos, quando necessário e sob confidencialidade.</li>
              <li>Autoridades, quando exigido por lei ou para defender direitos em processo regular.</li>
            </ul>
            <p>Não vendemos dados pessoais.</p>
          </>
        ),
      },
      {
        id: 'seguranca',
        title: '7. Segurança',
        body: (
          <p>
            Aplicamos segregação por tenant, controle de acesso, criptografia de segredos, trilhas de auditoria e monitoramento. No Desktop, você também é
            responsável pelo SO, backups, permissões de pasta e pelas capabilities concedidas aos agentes.
          </p>
        ),
      },
      {
        id: 'direitos',
        title: '8. Seus direitos',
        body: (
          <>
            <p>Conforme a LGPD e legislação aplicável, você pode solicitar:</p>
            <ul className="legal-list">
              <li>confirmação de tratamento e acesso;</li>
              <li>correção de dados incompletos ou desatualizados;</li>
              <li>anonimização, bloqueio ou eliminação de dados desnecessários;</li>
              <li>portabilidade, quando aplicável;</li>
              <li>informação sobre compartilhamento e sobre o consentimento, quando utilizado.</li>
            </ul>
            <p>
              Envie pedidos para <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a>. Podemos solicitar verificação de identidade. Consulte
              também a <a href="/retention">política de retenção</a> para prazos e exclusão.
            </p>
          </>
        ),
      },
      {
        id: 'alteracoes',
        title: '9. Alterações',
        body: (
          <p>
            Podemos atualizar esta política com nova data de vigência. Mudanças relevantes serão comunicadas no site ou por e-mail quando apropriado. O uso
            continuado após a vigência constitui ciência da versão publicada.
          </p>
        ),
      },
    ],
  },
  retention: {
    kind: 'retention',
    eyebrow: 'Política de retenção',
    title: 'Retenção e exclusão de dados',
    intro:
      'Esta política define por quanto tempo mantemos diferentes categorias de dados, como solicitar exportação ou exclusão e quando uma retenção legal pode suspender a eliminação.',
    summary: [
      'Dados locais do Desktop ficam no seu dispositivo até você removê-los.',
      'No Cloud, logs e artefatos operacionais seguem retenção padrão de 30 dias, configurável por endpoint.',
      'Cobrança e auditoria podem exigir prazos maiores por obrigação legal.',
      'Legal hold suspende exclusão de registros específicos até liberação formal.',
    ],
    sections: [
      {
        id: 'contribuicoes',
        title: 'Retenção dos registros de contribuição',
        body: (
          <>
            <p>
              Comentários de aceite e histórico de autoria permanecem no GitHub enquanto disponíveis, sujeitos às regras da plataforma e às necessidades de
              prova dos direitos sobre contribuições incorporadas. Pedidos de correção ou redução da exposição na página de colaboradores são recebidos por
              contact@lilka.tech. A exclusão de dados do aplicativo não elimina automaticamente commits ou registros públicos de contribuição. A licença de uma
              contribuição já incorporada não depende da manutenção de seu nome na página de colaboradores.
            </p>
            <p>
              <a href="/contribute">Leia o acordo de contribuição</a> · <a href="/contributors">Créditos do projeto</a>
            </p>
          </>
        ),
      },
      {
        id: 'principios',
        title: '1. Princípios',
        body: (
          <p>
            Retemos dados apenas pelo tempo necessário para operar o produto, cumprir contratos, resolver disputas, manter segurança e atender obrigações
            legais. Quando o prazo expira, eliminamos ou anonimizamos conforme o tipo de dado e backups em ciclo.
          </p>
        ),
      },
      {
        id: 'prazos',
        title: '2. Prazos por categoria',
        body: (
          <>
            <p>Os prazos abaixo descrevem o padrão durante o beta. Planos comerciais podem definir limites diferentes em contrato.</p>
            {retentionTable()}
          </>
        ),
      },
      {
        id: 'local',
        title: '3. Dados locais (Desktop)',
        body: (
          <>
            <p>
              Banco local, caches, gravações e estado do app permanecem no dispositivo. Desinstalar o Lilka Desktop não remove automaticamente pastas de projeto
              nem o diretório <code>~/.lilka/</code>.
            </p>
            <p>
              Para apagar dados locais, remova projetos no app, exclua pastas associadas e, se desejar, apague manualmente <code>~/.lilka/</code> após backup.
            </p>
          </>
        ),
      },
      {
        id: 'cloud',
        title: '4. Dados no Lilka Cloud',
        body: (
          <>
            <p>
              Runs, eventos, logs e artefatos de webhooks são eliminados após o prazo de retenção do endpoint ou do tenant. O valor padrão é{' '}
              <strong>30 dias</strong>, ajustável entre 1 e 365 dias por endpoint de webhook quando o recurso estiver disponível no plano.
            </p>
            <p>
              Metadados de conta podem permanecer por um período adicional após encerramento para fins de auditoria, cobrança pendente e prevenção de fraude.
            </p>
          </>
        ),
      },
      {
        id: 'exclusao',
        title: '5. Exclusão de conta e tenant',
        body: (
          <>
            <p>O fluxo de exclusão é verificável e pode incluir:</p>
            <ol className="legal-list legal-list-ordered">
              <li>solicitação pelo responsável do tenant ou titular;</li>
              <li>confirmação de identidade e janela de arrependimento, quando aplicável;</li>
              <li>bloqueio de novos workloads;</li>
              <li>eliminação de dados operacionais dentro dos prazos de retenção;</li>
              <li>manutenção mínima de registros exigidos por lei.</li>
            </ol>
            <p>
              Envie pedidos para <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a> com o assunto &quot;Exclusão de dados&quot;.
            </p>
          </>
        ),
      },
      {
        id: 'legal-hold',
        title: '6. Retenção legal (legal hold)',
        body: (
          <p>
            Podemos suspender a exclusão de registros específicos quando houver investigação, disputa, ordem judicial ou obrigação regulatória. O hold é
            levantado quando a restrição deixa de existir. Backups expiram em ciclos próprios e não são restaurados após exclusão confirmada, salvo exigência
            legal.
          </p>
        ),
      },
      {
        id: 'exportacao',
        title: '7. Exportação',
        body: (
          <>
            <p>Antes de excluir um tenant ou projeto crítico, exporte o que precisar preservar:</p>
            <ul className="legal-list">
              <li>
                <strong>Desktop:</strong> pastas de projeto, harness em Git e snapshots via recursos nativos do app.
              </li>
              <li>
                <strong>Cloud:</strong> solicitação de exportação pelo responsável do tenant, sujeita ao plano e ao estado da conta.
              </li>
            </ul>
            <p>
              Para exportação assistida, contate <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a>.
            </p>
          </>
        ),
      },
    ],
  },
  terms: {
    kind: 'terms',
    eyebrow: 'Termos de uso',
    title: 'Termos do Lilka',
    intro:
      'Ao usar o Lilka Desktop, serviços Cloud (beta), site ou marketplace, você concorda com estes termos. Durante o beta, recursos, limites, preços e disponibilidade podem mudar com aviso prévio.',
    summary: [
      'Você é responsável por permissões de agentes, revisão de saídas e uso autorizado de projetos.',
      'O código-fonte é disponibilizado sob Elastic License 2.0 — uso comercial permitido com restrições de SaaS competidor.',
      'Lilka Cloud e Marketplace têm regras adicionais de quotas, conteúdo e pagamentos.',
      'O beta é fornecido sem garantia de disponibilidade contínua.',
    ],
    sections: [
      {
        id: 'contribuicoes',
        title: 'Contribuições, autoria e demonstrações',
        body: (
          <>
            <p>
              O envio de contribuições ao produto segue o acordo de contribuição, com permissão para incorporar, adaptar, distribuir e sublicenciar o trabalho,
              preservando a autoria. Abrir um PR ou visitar o site não substitui o aceite autenticado. Nenhum PR é integrado automaticamente. Os vídeos de
              motion do website são ilustrações explicativas, não gravações de execuções reais nem promessa de resultado. Capacidades dependem da versão
              instalada, das permissões, do backend e do modelo escolhido.
            </p>
            <p>
              <a href="/contribute">Leia o acordo de contribuição</a> · <a href="/contributors">Créditos do projeto</a>
            </p>
          </>
        ),
      },
      {
        id: 'aceitacao',
        title: '1. Aceitação e elegibilidade',
        body: (
          <p>
            Você deve ter capacidade legal para contratar e usar o serviço apenas em nome de organizações para as quais tenha autorização. Ao criar conta ou
            instalar o app, você declara que as informações fornecidas são verdadeiras e que manterá credenciais em segurança.
          </p>
        ),
      },
      {
        id: 'servico',
        title: '2. Descrição do serviço',
        body: (
          <>
            <p>O Lilka oferece:</p>
            <ul className="legal-list">
              <li>
                <strong>Desktop:</strong> workspace local para agentes, agências, memória, Work, Harness e marketplace integrado.
              </li>
              <li>
                <strong>Cloud (beta):</strong> execução contínua de workloads autorizados, webhooks, schedules, logs e artefatos.
              </li>
              <li>
                <strong>Marketplace:</strong> catálogo de agents, agências, skills, temas e pacotes publicados por Lilka e terceiros.
              </li>
            </ul>
            <p>Funcionalidades podem exigir versão mínima do app, provider configurado ou plano específico.</p>
          </>
        ),
      },
      {
        id: 'agentes',
        title: '3. Agentes, automação e sua responsabilidade',
        body: (
          <>
            <p>
              Agentes podem ler arquivos, executar comandos, chamar APIs e alterar repositórios conforme as capabilities concedidas. Saídas podem estar
              incorretas, incompletas ou causar efeitos indesejados.
            </p>
            <p>
              Você é responsável por revisar permissões, prompts, triggers, memórias e resultados antes de usar em produção ou em dados sensíveis. O Lilka não
              substitui julgamento humano nem auditoria da sua organização.
            </p>
          </>
        ),
      },
      {
        id: 'uso-aceitavel',
        title: '4. Uso aceitável',
        body: (
          <ul className="legal-list">
            <li>Não use o Lilka para atividades ilegais, invasão, malware, fraude ou violação de direitos de terceiros.</li>
            <li>Não contorne limites de quota, isolamento de tenant ou controles de segurança.</li>
            <li>Não publique no marketplace conteúdo sem direitos ou que exponha segredos de terceiros.</li>
            <li>Não sobrecarregue a infraestrutura de forma abusiva ou automatizada sem autorização.</li>
          </ul>
        ),
      },
      {
        id: 'cloud-byok',
        title: '5. Cloud, BYOK e custos de terceiros',
        body: (
          <>
            <p>
              Planos Cloud estão sujeitos a quotas, fair use e disponibilidade regional. Chaves e contas de provedores de IA (BYOK) pertencem ao usuário; custos
              desses provedores não estão incluídos salvo indicação expressa.
            </p>
            <p>Podemos suspender workloads que representem risco de segurança, abuso ou inadimplência.</p>
          </>
        ),
      },
      {
        id: 'marketplace',
        title: '6. Marketplace',
        body: (
          <>
            <p>
              Criadores devem possuir direitos sobre o que publicam e respeitar licenças de pacotes de terceiros. O preview público não expõe prompts internos,
              skills proprietárias nem segredos.
            </p>
            <p>
              Compras pagas, payouts a criadores e termos comerciais específicos serão regidos por contrato adicional quando disponíveis. Até lá, instalações
              gratuitas seguem a licença declarada de cada pacote.
            </p>
          </>
        ),
      },
      {
        id: 'licenca',
        title: '7. Licença do software',
        body: (
          <p>
            O código-fonte do Lilka é disponibilizado sob a <strong>Elastic License 2.0</strong>. É permitido usar, copiar, modificar e redistribuir conforme a
            licença, mas não oferecer o Lilka — ou versão modificada com funcionalidade substancial equivalente — como serviço hospedado gerenciado a terceiros.
            Nome e marca Lilka não são licenciados com o código.
          </p>
        ),
      },
      {
        id: 'propriedade',
        title: '8. Propriedade intelectual e feedback',
        body: (
          <p>
            Você mantém direitos sobre seus projetos, prompts e conteúdos. Concede ao Lilka licença limitada para hospedar, processar e exibir esse conteúdo
            apenas para operar o serviço. Sugestões podem orientar melhorias, mas o uso do aplicativo não transfere seus projetos ao Lilka. Código, design e
            documentação enviados para integrar o produto seguem o acordo específico em /contribute, com aceite verificável e crédito de autoria.
          </p>
        ),
      },
      {
        id: 'disponibilidade',
        title: '9. Beta, garantias e responsabilidade',
        body: (
          <>
            <p>
              Durante o beta, o serviço é fornecido &quot;no estado em que se encontra&quot;, sem garantia de disponibilidade contínua ou ausência de erros. Na
              extensão permitida por lei, a responsabilidade total do Lilka limita-se aos valores pagos pelo serviço no período de doze meses anteriores ao
              evento que originou a reclamação.
            </p>
            <p>
              Nada nestes termos exclui responsabilidades que não possam ser limitadas por lei, incluindo dolo ou violações de direitos do consumidor quando
              aplicável.
            </p>
          </>
        ),
      },
      {
        id: 'encerramento',
        title: '10. Encerramento',
        body: (
          <p>
            Você pode encerrar o uso a qualquer momento. Podemos suspender ou encerrar contas que violem estes termos ou representem risco. Após encerramento,
            dados cloud seguem a <a href="/retention">política de retenção</a>.
          </p>
        ),
      },
      {
        id: 'alteracoes-contato',
        title: '11. Alterações e contato',
        body: (
          <p>
            Podemos atualizar estes termos com aviso e nova data de vigência. Dúvidas jurídicas ou contratuais:{' '}
            <a href={`mailto:${privacyContactEmail}`}>{privacyContactEmail}</a>. Suporte técnico: <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
          </p>
        ),
      },
    ],
  },
};
