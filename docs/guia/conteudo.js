// Fonte unica do guia do usuario. O .docx e o .pdf saem dos dois renderizadores
// que leem este arquivo, para as palavras nao divergirem entre os formatos.
//
// Restricao do pedido: o texto visivel nao usa parenteses, asterisco nem hifen.
// O verificador em checar.js recusa o build se algum deles aparecer.

module.exports = {
  titulo: 'Guia do usuário',
  subtitulo: 'IARA, a sua assistente por voz',
  data: 'Novembro de 2026',

  blocos: [
    { t: 'p', texto: 'Este guia explica como entrar e como conversar com a IARA. São poucos passos, e você não precisa de nenhum conhecimento técnico para seguir.' },

    { t: 'h1', texto: 'O que é a IARA' },
    { t: 'p', texto: 'A IARA é uma assistente por voz. Você fala com ela como falaria com alguém no telefone, e ela responde na hora, com voz e com o rosto na tela. Não tem formulário para preencher nem caixa de texto para digitar. É conversa mesmo.' },
    { t: 'p', texto: 'Ela existe para apoiar o cuidado com a saúde mental no trabalho. Para usar, você precisa de um celular ou computador com microfone e acesso à internet.' },

    { t: 'h1', texto: 'Dois jeitos de usar' },
    { t: 'p', texto: 'Você conversa com a IARA pelo navegador ou pelo aplicativo de Android. A conversa é a mesma nos dois. O que muda é a forma de se identificar.' },
    { t: 'tabela', colunas: [2900, 3063, 3063],
      cabecalho: ['', 'Pelo navegador', 'Pelo aplicativo'],
      linhas: [
        ['Precisa instalar algo', 'Não', 'Sim, o aplicativo'],
        ['Como você se identifica', 'Com o seu telefone', 'Com email e senha'],
        ['Tem senha', 'Não', 'Você cria a sua'],
        ['Melhor para', 'Começar rápido, em qualquer aparelho', 'Uso no dia a dia, sempre no mesmo celular'],
      ] },
    { t: 'p', texto: 'Na dúvida, comece pelo navegador. Leva menos de um minuto.' },

    { t: 'h1', texto: 'O código da sua empresa' },
    { t: 'p', texto: 'Antes de tudo você precisa do código da sua empresa. Quem contratou a IARA recebe esse código e repassa para a equipe. Sem ele a conversa não abre, e isso é de propósito: o código é o que garante que apenas a sua equipe usa o serviço contratado.' },
    { t: 'p', texto: 'O código tem oito caracteres, entre letras e números, no estilo ABCD2345. Ele nunca usa as letras O, I e L nem os números zero e um, justamente para você não confundir letra com número na hora de digitar.' },
    { t: 'p', texto: 'Se você não tem o código em mãos, peça para quem cuida do assunto na sua empresa. Em geral é o RH, a área de segurança do trabalho ou a pessoa que apresentou a IARA para vocês.' },

    { t: 'h1', texto: 'Entrar pelo navegador' },
    { t: 'p', texto: 'O endereço é www.iara.ia.br', negrito: true },
    { t: 'p', texto: 'Na maioria dos casos a sua empresa envia um link que já traz o código dentro dele, parecido com este:' },
    { t: 'destaque', texto: 'www.iara.ia.br/?codigo=ABCD2345' },
    { t: 'p', texto: 'Quando você abre um link assim, o código já vem preenchido e você nem vê o campo dele. Se o seu link não trouxer o código, aparece um campo para você digitar.' },
    { t: 'figuras', itens: [
      { arquivo: 'web-1-telefone.png', legenda: 'Digite o telefone e toque em Continuar.' },
      { arquivo: 'web-2-comecar.png', legenda: 'Depois toque em Conversar com a IARA.' },
    ] },
    { t: 'nota', texto: 'Na primeira tela aparece também o campo do código de acesso, caso o seu link não traga o código.' },

    { t: 'h2', texto: 'Passo a passo' },
    { t: 'passos', itens: [
      'Abra o link no navegador do celular ou do computador. Funciona no Chrome, no Safari, no Edge e no Firefox.',
      'Digite o seu telefone com DDD, começando pelos dois dígitos da sua cidade. O campo vai formatando o número enquanto você digita.',
      'Se quiser, escreva o seu nome. É opcional e serve só para a IARA te chamar pelo nome.',
      'Se aparecer o campo do código de acesso, digite o código da sua empresa.',
      'Toque em Continuar.',
      'Na tela seguinte, toque em Conversar com a IARA.',
      'O navegador vai pedir permissão para usar o microfone. Toque em Permitir. Sem essa permissão ela não consegue te ouvir.',
      'Espere alguns segundos até o rosto dela aparecer. Ela começa a conversa falando com você.',
    ] },

    { t: 'h2', texto: 'Por que o telefone e não uma senha' },
    { t: 'p', texto: 'A plataforma reconhece você pelo número do telefone, então é ele que liga a conversa ao seu cadastro. Não enviamos SMS e não ligamos para você. O número serve apenas para te identificar.' },
    { t: 'p', texto: 'O seu número fica guardado só naquela aba do navegador. Se você fechar a aba, ele é esquecido. Isso é intencional, porque muita gente usa um computador compartilhado no trabalho e o próximo colega não deve encontrar os seus dados ali.' },
    { t: 'p', texto: 'Para usar outro número, toque em Trocar telefone na tela inicial.' },

    { t: 'h1', texto: 'Entrar pelo aplicativo de Android' },
    { t: 'h2', texto: 'Instalar' },
    { t: 'p', texto: 'O aplicativo não está na loja do Google, então a instalação é feita a partir de um arquivo que a sua empresa envia, com final ponto apk.' },
    { t: 'passos', itens: [
      'Baixe no celular o arquivo enviado pela sua empresa.',
      'Toque no arquivo baixado para iniciar a instalação.',
      'O Android vai avisar que a instalação não vem da loja e pedir a sua confirmação. Confirme e siga até o fim.',
    ] },

    { t: 'h2', texto: 'Primeira vez, criando a sua conta' },
    { t: 'passos', itens: [
      'Abra o aplicativo.',
      'Toque em Não tenho conta, quero me cadastrar.',
      'Preencha o seu nome, o seu email e uma senha de pelo menos oito caracteres.',
      'No campo do código da empresa, digite o código que a sua empresa passou.',
      'Toque em Criar conta.',
    ] },
    { t: 'p', texto: 'Pronto. Você entra direto, sem precisar digitar a senha outra vez na sequência.' },

    { t: 'h2', texto: 'Nas próximas vezes' },
    { t: 'passos', itens: [
      'Abra o aplicativo.',
      'Digite o seu email e a sua senha.',
      'Toque em Entrar.',
    ] },

    { t: 'figuras', itens: [
      { arquivo: 'app-1-entrar.png', legenda: 'A tela de entrar, com email e senha.' },
      { arquivo: 'app-2-criar-conta.png', legenda: 'A tela de criar conta, onde entra o código da empresa.' },
    ] },

    { t: 'h2', texto: 'O que é bom saber' },
    { t: 'marcadores', itens: [
      'O código da empresa é digitado uma única vez, no cadastro. Depois disso ele fica ligado à sua conta e o aplicativo não pede mais.',
      'O aplicativo mantém você conectado por trinta dias. Nesse período, abrir o aplicativo já leva direto para a tela de conversar. Passado o prazo, ele pede o email e a senha de novo.',
      'Para sair, toque em Sair da conta, na parte de baixo da tela inicial. Vale usar se for emprestar o celular para alguém.',
      'Por enquanto o aplicativo não tem recuperação de senha. Se você esquecer a sua, fale com quem cuida da IARA na sua empresa. Enquanto isso, você pode conversar pelo navegador, que não usa senha.',
    ] },

    { t: 'h1', texto: 'A conversa' },
    { t: 'p', texto: 'Toque em Conversar com a IARA e aguarde o rosto dela aparecer. Ela fala primeiro, se apresentando.' },
    { t: 'p', texto: 'Fale normalmente, no seu ritmo. Não precisa segurar botão nem esperar sinal nenhum. Ela escuta enquanto você fala e responde quando você termina.' },
    { t: 'p', texto: 'Você pode interromper. Se ela estiver falando e você quiser cortar, basta começar a falar: ela para e escuta você.' },
    { t: 'p', texto: 'Embaixo da tela ficam dois botões redondos. O da esquerda, com o desenho de um microfone, deixa você no mudo, útil se alguém entrar na sala. O vermelho, com o desenho de um telefone, encerra a conversa.' },
    { t: 'figuras', itens: [
      { arquivo: 'app-3-inicio.png', legenda: 'A tela inicial, com o botão de começar a conversa.' },
      { arquivo: 'app-4-conversa.png', legenda: 'A conversa em andamento, com o tempo no alto e os dois botões embaixo.' },
    ] },
    { t: 'nota', texto: 'Estas duas telas são do aplicativo. No navegador elas são muito parecidas.' },

    { t: 'h2', texto: 'Limites da conversa' },
    { t: 'marcadores', itens: [
      'Cada conversa dura no máximo vinte minutos. Ao chegar nesse tempo ela se encerra e avisa na tela.',
      'Se ficar muito tempo sem ninguém falar, a conversa também se encerra, por inatividade.',
      'Você pode começar outra conversa na hora, quantas vezes precisar, enquanto a sua empresa tiver tempo disponível no plano contratado.',
    ] },

    { t: 'h1', texto: 'Quando algo não funciona' },
    { t: 'tabela', colunas: [3100, 5926],
      cabecalho: ['O que você percebe', 'O que fazer'],
      linhas: [
        ['Ela não me escuta', 'Verifique se o microfone está liberado. No navegador, recarregue a página e toque em Permitir quando ele pedir. No celular, confira as permissões do aplicativo nos ajustes do Android.'],
        ['Vejo o rosto dela mas não sai som', 'Toque uma vez na tela. Alguns navegadores só liberam o som depois de um toque da pessoa. Confira também o volume do aparelho.'],
        ['Aparece um aviso sobre o código', 'O código pode estar digitado errado, pode ter vencido ou o tempo do plano pode ter terminado. Confirme o código com a sua empresa.'],
        ['Diz que falta o DDD', 'Digite o número completo, com os dois dígitos da sua cidade na frente.'],
        ['A tela fica presa em Chamando a IARA', 'Em geral é a conexão. Espere alguns segundos e, se não abrir, encerre e tente de novo em uma rede melhor.'],
        ['Esqueci a senha do aplicativo', 'Fale com quem cuida da IARA na sua empresa. Pelo navegador você entra sem senha, usando o telefone.'],
      ] },

    { t: 'h1', texto: 'Privacidade' },
    { t: 'p', texto: 'O que guardamos de você é o seu telefone e, se você escreveu, o seu nome. O telefone serve para reconhecer o seu cadastro e nada além disso.' },
    { t: 'p', texto: 'Nos registros técnicos o número aparece escondido, com apenas os últimos dígitos visíveis. No serviço que transporta o áudio da conversa, você aparece identificado por um código embaralhado, nunca pelo seu telefone.' },
    { t: 'p', texto: 'A sua empresa é quem responde pelo tratamento dos seus dados. Se tiver dúvida sobre isso, fale com ela.' },

    { t: 'h1', texto: 'Em resumo' },
    { t: 'tabela', colunas: [2600, 6426],
      cabecalho: ['Para entrar', 'Você precisa de'],
      linhas: [
        ['Pelo navegador', 'O link da sua empresa e o seu telefone com DDD'],
        ['Pelo aplicativo', 'O seu email, a sua senha e, só no primeiro acesso, o código da empresa'],
      ] },
    { t: 'nota', texto: 'Qualquer dúvida, fale com quem cuida da IARA na sua empresa.' },
  ],
}
