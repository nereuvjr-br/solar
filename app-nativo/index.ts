// O aplicativo do Deye Bridge: o mesmo painel da usina, mas nativo (Expo / React Native), como o aplicativo do intimador.
import { registerRootComponent } from "expo";

import "./src/tarefa"; // a tarefa em segundo plano precisa ser definida logo ao iniciar, fora de qualquer tela
import App from "./src/App";

registerRootComponent(App);
