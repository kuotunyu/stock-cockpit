import { EventEmitter } from "node:events";

export class FubonSDK {
  login() {}
  logout() {}
  initRealtime() {
    const stock = new EventEmitter();
    stock.connect = async () => {};
    stock.disconnect = () => {};
    stock.subscribe = ({ channel, symbol, symbols = [symbol] }) => {
      const emit = message => stock.emit("message", JSON.stringify(message));
      emit({ event: "subscribed", data: symbols.map(symbol => ({ channel, symbol })) });
      for (const code of symbols) {
        emit({ event: "data", channel, data: { symbol: code, serial: 10, price: 1210, size: 2, time: Date.now() * 1000 } });
      }
    };
    this.marketdata = {
      webSocketClient: { stock },
      restClient: { stock: { intraday: { quote: ({ symbol }) => ({ symbol, lastPrice: 1200 }) } } },
    };
  }
}
