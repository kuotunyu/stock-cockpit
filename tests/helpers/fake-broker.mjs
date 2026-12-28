import { EventEmitter } from "node:events";

export class FubonSDK {
  login() {}
  logout() {}
  initRealtime() {
    const stock = new EventEmitter();
    stock.connect = async () => {};
    stock.disconnect = () => {};
    stock.subscribe = ({ channel, symbol }) => {
      const emit = message => stock.emit("message", JSON.stringify(message));
      emit({ event: "subscribed", data: { channel, symbol } });
      emit({ event: "data", channel, data: { symbol, serial: 10, price: 1210, size: 2, time: Date.now() * 1000 } });
    };
    this.marketdata = {
      webSocketClient: { stock },
      restClient: { stock: { intraday: { quote: ({ symbol }) => ({ symbol, lastPrice: 1200 }) } } },
    };
  }
}
