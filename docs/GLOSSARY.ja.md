# ParaBus 用語集

画面とマニュアルで使う呼び方です。

| 表示 | 意味 |
| --- | --- |
| VC Bus | 1つのDiscord VCの参加者の声をまとめる音声の通り道。参加者のVC Bus送信量・ON/OFFを反映します。 |
| GROUP | 複数の通常VC BusをまとめるBus。各VC BusのMASTER・MUTE後の音声を加算します。入れ子にはできません。 |
| 出力セレクター（SELECTOR） | 出力先ごとに流すVC Busを選び、フェードで切り替えるBus。MIXの種別表示はSELECTORです。 |
| MASTER | そのBus全体の音量。MASTER ON / MASTER MUTEDでミュートを切り替えます。 |
| CUE / PFL | 本線とは別に試聴する操作。BusはMASTER前の音声です。未承認の参加者と緊急ミュート中は無音です。 |
| COMP | 大きな音を圧縮するコンプレッサー。OFF・弱・中・強を選択。保存済みやAPIの数値が一致しなければ「カスタム」です。 |
| LIMITER | 過大な音を抑える保護。通常ONのまま使用し、変更はSETUP中だけ行います。 |
| HPF | 低音を減らすフィルター。参加者の既定はON・80 Hzです。ON/OFFで周波数の保存値は変わりません。 |
| GR | ゲインリダクション。COMP / LIMITERが音量を抑えている量（dB）。 |
| OUT | BusのMASTER・MUTEと出力LIMITER後のメーター。出力chの割り当てとは別に、そのBusの処理結果を示します。 |
| 承認（ALLOW） | 参加者を本線・CUEへ通す許可。APPROVEDは承認済み、PENDINGは承認待ち。通常の承認を記憶し、再参加・再起動後に戻します。Trustedとは別です。 |
| SETUP / READY / ON AIR | 準備・待機・本番の状態。起動時はSETUP。構成変更はSETUPのみ、フェーダー・セレクターの切り替えなどはON AIRでも操作できます。 |

Busの録音とCUE/PFLはMASTER前です。実際の出力chの音声を録音する場合はMain Outputを選びます。保存・復元、承認のリセット、COMPの数値は[マニュアル](manual.html#restore)を参照してください。
