// runas-funnel: o Tailscale Funnel que vem dentro do Runas-Codex (16/12/2026, ADR 0042).
//
// Roda o Tailscale dentro deste processo (tsnet, em espaço de usuário): nada é instalado no sistema, não pede
// administrador e não mexe num Tailscale que a pessoa já tenha. A conta e o nó ficam na pasta `--dir` (dados do app).
// O processo conversa com o app por linhas JSON na saída padrão:
//
//	{"event":"login","url":"https://login.tailscale.com/a/…"}       entrar na conta (primeira vez ou chave vencida)
//	{"event":"enable-funnel","url":"https://login.tailscale.com/f/…"} ligar HTTPS e Funnel na rede da pessoa
//	{"event":"ready","url":"https://<nó>.<rede>.ts.net"}            o Funnel está servindo a sala
//	{"event":"error","message":"…"}                                    não deu; o processo encerra
//
// Ele espera a pessoa entrar na conta e ligar o Funnel no navegador, sem precisar gerar o link de novo. Encerra quando
// a entrada padrão fecha (o app fechou) ou com SIGINT/SIGTERM.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"tailscale.com/ipn"
	"tailscale.com/ipn/ipnstate"
	"tailscale.com/tailcfg"
	"tailscale.com/tsnet"
)

func emit(fields map[string]string) {
	line, _ := json.Marshal(fields)
	fmt.Println(string(line))
}

func fail(message string) {
	emit(map[string]string{"event": "error", "message": message})
	os.Exit(1)
}

// O app encerrou de propósito (fechou a sala ou trocou a saída): sai sem erro.
func failUnlessCancelled(ctx context.Context, err error) {
	if ctx.Err() != nil {
		os.Exit(0)
	}
	fail(err.Error())
}

func main() {
	if len(os.Args) < 2 {
		fail("Use: runas-funnel serve|logout --dir <pasta> [--target http://127.0.0.1:PORTA]")
	}
	command := os.Args[1]
	flags := flag.NewFlagSet(command, flag.ExitOnError)
	dir := flags.String("dir", "", "pasta do estado do Tailscale")
	hostname := flags.String("hostname", "runas-codex", "nome do computador na rede Tailscale")
	target := flags.String("target", "", "endereço local da sala")
	verbose := flags.Bool("verbose", false, "registro do Tailscale na saída de erro")
	_ = flags.Parse(os.Args[2:])
	if *dir == "" {
		fail("Falta a pasta do estado (--dir).")
	}
	if err := os.MkdirAll(*dir, 0o700); err != nil {
		fail("Não deu para criar a pasta do Tailscale: " + err.Error())
	}

	logf := func(string, ...any) {}
	if *verbose {
		logf = log.New(os.Stderr, "tsnet: ", log.LstdFlags).Printf
	}
	server := &tsnet.Server{Dir: *dir, Hostname: *hostname, Logf: logf, UserLogf: logf}
	defer server.Close()

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	// O app fechou (ou morreu): a entrada padrão termina e o Funnel sai junto.
	go func() { _, _ = io.Copy(io.Discard, os.Stdin); cancel() }()

	if err := server.Start(); err != nil {
		fail("O Tailscale não iniciou: " + err.Error())
	}
	client, err := server.LocalClient()
	if err != nil {
		fail("O Tailscale não iniciou: " + err.Error())
	}

	switch command {
	case "logout":
		if err := client.Logout(ctx); err != nil {
			fail("Não deu para sair da conta: " + err.Error())
		}
		emit(map[string]string{"event": "logged-out"})
		return
	case "serve":
	default:
		fail("Comando desconhecido: " + command)
	}

	destination, err := url.Parse(*target)
	if err != nil || destination.Scheme != "http" || destination.Host == "" {
		fail("Endereço local da sala inválido (--target).")
	}

	status, err := waitRunning(ctx, client)
	if err != nil {
		failUnlessCancelled(ctx, err)
	}
	status, err = waitFunnel(ctx, client, status)
	if err != nil {
		failUnlessCancelled(ctx, err)
	}

	listener, err := server.ListenFunnel("tcp", ":443")
	if err != nil {
		fail("O Tailscale não abriu o Funnel: " + err.Error())
	}
	proxy := &httputil.ReverseProxy{
		Rewrite: func(request *httputil.ProxyRequest) {
			request.SetURL(destination)
			// A sala confere a origem do WebSocket pelo Host e pelo X-Forwarded-Proto, como no `tailscale funnel`.
			request.Out.Host = request.In.Host
			request.SetXForwarded()
		},
		FlushInterval: -1,
		ErrorLog:      log.New(io.Discard, "", 0),
	}
	httpServer := &http.Server{Handler: proxy, ReadHeaderTimeout: 20 * time.Second}
	go func() {
		if err := httpServer.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) && !errors.Is(err, net.ErrClosed) {
			fail("O Funnel parou: " + err.Error())
		}
	}()
	emit(map[string]string{"event": "ready", "url": "https://" + strings.TrimSuffix(status.Self.DNSName, ".")})
	<-ctx.Done()
	shutdown, done := context.WithTimeout(context.Background(), 3*time.Second)
	defer done()
	_ = httpServer.Shutdown(shutdown)
}

type localClient interface {
	Status(context.Context) (*ipnstate.Status, error)
	StartLoginInteractive(context.Context) error
}

// waitRunning espera o nó conectar; se precisar entrar na conta, avisa o endereço de login (e o novo, se mudar).
func waitRunning(ctx context.Context, client localClient) (*ipnstate.Status, error) {
	asked := false
	lastURL := ""
	for {
		status, err := client.Status(ctx)
		if err == nil {
			if status.BackendState == ipn.Running.String() && status.Self != nil && status.Self.DNSName != "" {
				return status, nil
			}
			if status.BackendState == ipn.NeedsLogin.String() && status.AuthURL == "" && !asked {
				asked = true
				if err := client.StartLoginInteractive(ctx); err != nil {
					return nil, fmt.Errorf("O Tailscale não abriu o login: %w", err)
				}
			}
			if status.AuthURL != "" && status.AuthURL != lastURL {
				lastURL = status.AuthURL
				emit(map[string]string{"event": "login", "url": status.AuthURL})
			}
		}
		select {
		case <-ctx.Done():
			return nil, errors.New("Cancelado.")
		case <-time.After(time.Second):
		}
	}
}

// waitFunnel espera a rede permitir o Funnel neste nó (HTTPS e atributo funnel); se não permitir, avisa a página
// que liga os dois, a mesma que o `tailscale funnel` mostra.
func waitFunnel(ctx context.Context, client interface {
	localClient
	QueryFeature(context.Context, string) (*tailcfg.QueryFeatureResponse, error)
}, status *ipnstate.Status) (*ipnstate.Status, error) {
	asked := false
	for {
		if ipn.CheckFunnelAccess(443, status.Self) == nil {
			return status, nil
		}
		if !asked {
			asked = true
			answer, err := client.QueryFeature(ctx, "funnel")
			if err != nil {
				return nil, fmt.Errorf("O Tailscale não respondeu se o Funnel pode ser ligado: %w", err)
			}
			if !answer.Complete {
				if answer.URL == "" {
					return nil, fmt.Errorf("O Funnel não pode ser ligado nesta rede Tailscale: %s", strings.TrimSpace(answer.Text))
				}
				emit(map[string]string{"event": "enable-funnel", "url": answer.URL})
			}
		}
		select {
		case <-ctx.Done():
			return nil, errors.New("Cancelado.")
		case <-time.After(2 * time.Second):
		}
		next, err := client.Status(ctx)
		if err == nil {
			status = next
		}
	}
}
